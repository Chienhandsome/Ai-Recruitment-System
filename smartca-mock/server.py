"""Máy chủ GIẢ LẬP VNPT SmartCA, chỉ dùng để demo đồ án.

Không phải dịch vụ của VNPT. Chữ ký tạo ra dùng chứng thư do CA demo tự cấp
nên không có giá trị pháp lý. Máy chủ trả lời đúng các API mà
backend/src/modules/contracts/smartca/smartca.gateway.ts gọi:

  POST /auth/authorize               trang đăng nhập (form POST từ frontend)
  POST /auth/token                   đổi code lấy access token
  POST /csc/credentials/list         danh sách chứng thư
  POST /csc/credentials/info         chi tiết chứng thư
  POST /csc/signature/sign           gửi yêu cầu ký
  POST /csc/credentials/gettraninfo  tra trạng thái giao dịch
  GET  /app                          "ứng dụng SmartCA" để xác nhận hoặc từ chối ký

PDF được ký thật bằng pyHanko (ký nối tiếp, giữ nguyên các byte gốc).
"""

from __future__ import annotations

import base64
import hashlib
import html
import json
import os
import re
import secrets
import sys
import threading
import time
import unicodedata
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

from asn1crypto import keys as asn1_keys
from asn1crypto import x509 as asn1_x509
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from pyhanko import stamp
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign import fields, signers
from pyhanko_certvalidator.registry import SimpleCertificateStore

HOST = os.environ.get("MOCK_HOST", "127.0.0.1")
PORT = int(os.environ.get("MOCK_PORT", "8765"))
CLIENT_ID = os.environ.get("MOCK_CLIENT_ID", "smartca-mock-client")
CLIENT_SECRET = os.environ.get("MOCK_CLIENT_SECRET", "smartca-mock-secret")
AUTO_APPROVE = os.environ.get("MOCK_AUTO_APPROVE", "false") == "true"
DATA = Path(os.environ.get("MOCK_DATA_DIR", Path(__file__).with_name("data")))
TOKEN_SECONDS = 3600
MAX_BODY = 25 * 1024 * 1024

# Mã trạng thái giao dịch mà backend hiểu: 1 thành công, 4001 hết hạn,
# 4002 từ chối, 4003/4004 lỗi. Giá trị khác được coi là đang chờ.
PENDING, SUCCESS, EXPIRED, REJECTED, FAILED = 0, 1, 4001, 4002, 4003
SIGNING = 2  # nội bộ: đang ký, backend vẫn thấy là chưa xong
TRAN_SECONDS = 300

lock = threading.Lock()
codes: dict[str, dict] = {}
tokens: dict[str, dict] = {}
transactions: dict[str, dict] = {}


# ---------------------------------------------------------------- chứng thư

def _write_private(path: Path, data: bytes):
    path.write_bytes(data)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _name(common_name: str, extra_ou: str | None = None):
    attrs = [
        x509.NameAttribute(NameOID.COUNTRY_NAME, "VN"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "SmartCA GIA LAP - DEMO DO AN"),
    ]
    if extra_ou:
        attrs.append(x509.NameAttribute(NameOID.ORGANIZATIONAL_UNIT_NAME, extra_ou))
    attrs.append(x509.NameAttribute(NameOID.COMMON_NAME, common_name))
    return x509.Name(attrs)


def load_ca():
    DATA.mkdir(parents=True, exist_ok=True)
    key_path, cert_path = DATA / "ca-key.pem", DATA / "ca.pem"
    if not cert_path.exists():
        key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
        now = datetime.now(timezone.utc)
        subject = _name("Demo SmartCA Root (GIA LAP)")
        cert = (
            x509.CertificateBuilder()
            .subject_name(subject)
            .issuer_name(subject)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(days=1))
            .not_valid_after(now + timedelta(days=3650))
            .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
            .add_extension(
                x509.KeyUsage(
                    digital_signature=False, content_commitment=False,
                    key_encipherment=False, data_encipherment=False,
                    key_agreement=False, key_cert_sign=True, crl_sign=True,
                    encipher_only=False, decipher_only=False,
                ),
                critical=True,
            )
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .sign(key, hashes.SHA256())
        )
        _write_private(key_path, key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        ))
        cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    key = serialization.load_pem_private_key(key_path.read_bytes(), None)
    cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
    return key, cert


CA_KEY, CA_CERT = load_ca()

# Docker: publish only the CA certificate (never the keys) where core-service reads it.
if os.environ.get("MOCK_PUBLISH_CA"):
    target = Path(os.environ["MOCK_PUBLISH_CA"])
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(CA_CERT.public_bytes(serialization.Encoding.PEM))


def slug(name: str) -> str:
    plain = unicodedata.normalize("NFKD", name.replace("đ", "d").replace("Đ", "D"))
    plain = plain.encode("ascii", "ignore").decode()
    value = re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-")
    return value[:40] or "nguoi-ky"


def ascii_text(name: str) -> str:
    plain = unicodedata.normalize("NFKD", name.replace("đ", "d").replace("Đ", "D"))
    return plain.encode("ascii", "ignore").decode()


def user_signer(credential_id: str):
    """Khóa và chứng thư của từng người ký, lưu trên đĩa để dấu vân tay không đổi."""
    folder = DATA / "users" / credential_id
    meta = json.loads((folder / "meta.json").read_text("utf-8"))
    key = serialization.load_pem_private_key((folder / "key.pem").read_bytes(), None)
    cert = x509.load_pem_x509_certificate((folder / "cert.pem").read_bytes())
    return meta, key, cert


def ensure_user(display_name: str) -> str:
    credential_id = "mock-" + slug(display_name)
    folder = DATA / "users" / credential_id
    with lock:
        if (folder / "cert.pem").exists():
            return credential_id
        folder.mkdir(parents=True, exist_ok=True)
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        now = datetime.now(timezone.utc)
        cert = (
            x509.CertificateBuilder()
            .subject_name(_name(ascii_text(display_name) or credential_id, "Chung thu demo"))
            .issuer_name(CA_CERT.subject)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(days=1))
            .not_valid_after(now + timedelta(days=365))
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(
                x509.KeyUsage(
                    digital_signature=True, content_commitment=True,
                    key_encipherment=False, data_encipherment=False,
                    key_agreement=False, key_cert_sign=False, crl_sign=False,
                    encipher_only=False, decipher_only=False,
                ),
                critical=True,
            )
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .add_extension(
                x509.AuthorityKeyIdentifier.from_issuer_public_key(CA_KEY.public_key()),
                critical=False,
            )
            .sign(CA_KEY, hashes.SHA256())
        )
        _write_private(folder / "key.pem", key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        ))
        (folder / "cert.pem").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        (folder / "meta.json").write_text(
            json.dumps({"displayName": display_name}, ensure_ascii=False), "utf-8"
        )
    return credential_id


def fingerprint(cert) -> str:
    return hashlib.sha256(cert.public_bytes(serialization.Encoding.DER)).hexdigest()


def sign_pdf(pdf: bytes, credential_id: str) -> bytes:
    meta, key, cert = user_signer(credential_id)
    der = lambda c: c.public_bytes(serialization.Encoding.DER)
    signer = signers.SimpleSigner(
        signing_cert=asn1_x509.Certificate.load(der(cert)),
        signing_key=asn1_keys.PrivateKeyInfo.load(key.private_bytes(
            serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )),
        cert_registry=SimpleCertificateStore.from_certs(
            [asn1_x509.Certificate.load(der(CA_CERT))]
        ),
    )
    reader = PdfFileReader(BytesIO(pdf))
    existing = len(reader.embedded_signatures)
    page_count = int(reader.root["/Pages"]["/Count"])
    # Ô chữ ký ở chân trang cuối: người ký thứ nhất bên trái, thứ hai bên phải.
    last = reader.root["/Pages"]
    while "/Kids" in last:
        last = last["/Kids"][-1].get_object()
    box = [float(v) for v in last.get("/MediaBox", [0, 0, 595, 842])]
    width = box[2] - box[0]
    x = box[0] + (24 if existing % 2 == 0 else width / 2 + 12)
    y = box[1] + 24
    field = f"SmartCA_Demo_{existing + 1}"
    style = stamp.TextStampStyle(
        stamp_text="KY SO GIA LAP (DEMO)\n%(signer)s\n%(ts)s",
        border_width=1,
    )
    pdf_signer = signers.PdfSigner(
        signers.PdfSignatureMetadata(
            field_name=field,
            reason="Ky hop dong lao dong (demo, khong co gia tri phap ly)",
        ),
        signer,
        stamp_style=style,
        new_field_spec=fields.SigFieldSpec(
            field, on_page=page_count - 1,
            box=(x, y, x + width / 2 - 36, y + 56),
        ),
    )
    out = pdf_signer.sign_pdf(
        IncrementalPdfFileWriter(BytesIO(pdf)),
        appearance_text_params={"signer": ascii_text(meta["displayName"])},
    )
    return out.getvalue()


# ------------------------------------------------------------- giao dịch

def tran_public(tran: dict) -> dict:
    content = {
        "tranId": tran["tranId"],
        "refTranId": tran["refTranId"],
        "credentialId": tran["credentialId"],
        "tranStatus": tran["status"],
    }
    if tran["status"] == SUCCESS:
        content["documents"] = [{"name": tran["name"], "dataSigned": tran["signed"]}]
    return content


def expire_old():
    now = time.time()
    for tran in transactions.values():
        if tran["status"] == PENDING and now - tran["createdAt"] > TRAN_SECONDS:
            tran["status"] = EXPIRED


def notify(tran: dict):
    url = tran.get("notifyUrl")
    if not url:
        return
    body = json.dumps({"refTranId": tran["refTranId"], "tranId": tran["tranId"]}).encode()
    request = urllib.request.Request(
        url, data=body, method="POST", headers={"Content-Type": "application/json"}
    )
    try:
        urllib.request.urlopen(request, timeout=30).close()
    except Exception as error:  # backend vẫn có nút "Kiểm tra lại"
        print(f"notify {url} failed: {error}", file=sys.stderr)


def decide(tran_id: str, approve: bool):
    with lock:
        tran = transactions.get(tran_id)
        if not tran or tran["status"] != PENDING:
            return False
        tran["status"] = SIGNING
    if approve:
        try:
            signed = sign_pdf(tran["pdf"], tran["credentialId"])
            tran["signed"] = base64.b64encode(signed).decode()
            tran["status"] = SUCCESS
        except Exception as error:
            print(f"sign {tran_id} failed: {error!r}", file=sys.stderr)
            tran["status"] = FAILED
    else:
        tran["status"] = REJECTED
    tran.pop("pdf", None)
    threading.Thread(target=notify, args=(tran,), daemon=True).start()
    return True


# ------------------------------------------------------------------- HTTP

PAGE = """<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<style>
body{{font-family:system-ui,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem;color:#0f172a}}
.banner{{background:#fef3c7;border:2px solid #d97706;padding:.75rem 1rem;border-radius:8px;font-weight:600}}
label{{display:block;margin:1rem 0 .25rem}} input{{width:100%;padding:.5rem;font-size:1rem;box-sizing:border-box}}
button{{padding:.5rem 1rem;font-size:1rem;margin:.75rem .5rem 0 0;cursor:pointer}}
.card{{border:1px solid #cbd5e1;border-radius:8px;padding:1rem;margin:1rem 0}}
code{{word-break:break-all}} .muted{{color:#64748b;font-size:.9rem}}
</style></head><body>
<p class="banner">MÁY CHỦ GIẢ LẬP SmartCA — KHÔNG PHẢI VNPT. Chỉ dùng để demo đồ án,
chữ ký tạo ra không có giá trị pháp lý.</p>
{body}</body></html>"""


def page(title: str, body: str) -> bytes:
    return PAGE.format(title=html.escape(title), body=body).encode("utf-8")


class Handler(BaseHTTPRequestHandler):
    server_version = "SmartCaMock/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.command, fmt % args))

    # ---- helpers
    def send(self, status: int, body: bytes, content_type: str, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in (extra or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def json(self, data, status=200):
        self.send(status, json.dumps(data).encode(), "application/json")

    def html(self, body: bytes, status=200):
        self.send(status, body, "text/html; charset=utf-8")

    def body(self) -> bytes:
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise ValueError("body too large")
        return self.rfile.read(length)

    def form(self) -> dict[str, str]:
        return {k: v[0] for k, v in parse_qs(self.body().decode("utf-8")).items()}

    def bearer(self):
        header = self.headers.get("Authorization", "")
        token = header[7:] if header.startswith("Bearer ") else ""
        with lock:
            session = tokens.get(token)
        if not session or session["until"] < time.time():
            self.json({"code": 401, "message": "invalid token"}, 401)
            return None
        return session

    # ---- routes
    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/", "/app"):
            return self.app()
        if path == "/trust-roots.pem":
            return self.send(200, CA_CERT.public_bytes(serialization.Encoding.PEM), "application/x-pem-file")
        self.json({"code": 404}, 404)

    def do_POST(self):
        path = urlsplit(self.path).path
        try:
            if path == "/auth/authorize":
                return self.authorize()
            if path == "/auth/token":
                return self.token()
            if path.startswith("/app/"):
                return self.app_decide(path)
            if path.startswith("/csc/"):
                data = json.loads(self.body() or b"{}")
                session = self.bearer()
                if session is None:
                    return
                return self.csc(path, session, data)
        except (ValueError, KeyError) as error:
            return self.json({"code": 400, "message": str(error)}, 400)
        self.json({"code": 404}, 404)

    def authorize(self):
        fields_ = self.form()
        if fields_.get("client_id") != CLIENT_ID:
            return self.html(page("Lỗi", "<p>client_id không đúng với cấu hình giả lập.</p>"), 400)
        redirect = fields_.get("redirect_uri", "")
        if not redirect.startswith(("http://", "https://")):
            return self.html(page("Lỗi", "<p>redirect_uri không hợp lệ.</p>"), 400)
        name = fields_.get("signer_name", "").strip()
        if not name:
            hidden = "".join(
                f'<input type="hidden" name="{html.escape(k)}" value="{html.escape(v)}">'
                for k, v in fields_.items()
            )
            body = f"""<h1>Đăng nhập SmartCA (giả lập)</h1>
<p>Nhập tên người ký. Cùng một tên sẽ luôn dùng lại cùng một chứng thư, nên admin
chỉ cần duyệt dấu vân tay một lần. Doanh nghiệp và ứng viên phải dùng hai tên khác nhau.</p>
<form method="post" action="/auth/authorize">{hidden}
<label for="n">Tên người ký</label>
<input id="n" name="signer_name" required maxlength="80" placeholder="Ví dụ: Công ty ABC - Nguyễn Văn A">
<button type="submit">Đồng ý cấp quyền ký</button></form>"""
            return self.html(page("Đăng nhập SmartCA (giả lập)", body))
        credential_id = ensure_user(name[:80])
        code = secrets.token_urlsafe(24)
        with lock:
            codes[code] = {
                "credentialId": credential_id,
                "redirect": redirect,
                "until": time.time() + 300,
            }
        query = urlencode({"code": code, "state": fields_.get("state", "")})
        sep = "&" if "?" in redirect else "?"
        self.send(302, b"", "text/plain", {"Location": f"{redirect}{sep}{query}"})

    def token(self):
        fields_ = self.form()
        with lock:
            grant = codes.pop(fields_.get("code", ""), None)
        if (
            fields_.get("grant_type") != "authorization_code"
            or fields_.get("client_id") != CLIENT_ID
            or fields_.get("client_secret") != CLIENT_SECRET
            or not grant
            or grant["until"] < time.time()
            or grant["redirect"] != fields_.get("redirect_uri")
        ):
            return self.json({"error": "invalid_grant"}, 400)
        access = secrets.token_urlsafe(32)
        with lock:
            tokens[access] = {
                "credentialId": grant["credentialId"],
                "until": time.time() + TOKEN_SECONDS,
            }
        self.json({"access_token": access, "token_type": "Bearer", "expires_in": TOKEN_SECONDS})

    def csc(self, path: str, session: dict, data: dict):
        mine = session["credentialId"]
        if path == "/csc/credentials/list":
            return self.json({"code": 0, "content": [mine]})
        if path == "/csc/credentials/info":
            if data.get("credentialId") != mine:
                return self.json({"code": 403, "message": "credential not owned"})
            _, _, cert = user_signer(mine)
            certs = [base64.b64encode(cert.public_bytes(serialization.Encoding.DER)).decode()]
            if data.get("certificates") == "chain":
                certs.append(base64.b64encode(CA_CERT.public_bytes(serialization.Encoding.DER)).decode())
            return self.json({"code": 0, "content": {"cert": {"status": "VALID", "certificates": certs}}})
        if path == "/csc/signature/sign":
            if data.get("credentialId") != mine:
                return self.json({"code": 403, "message": "credential not owned"})
            documents = data.get("datas") or []
            if len(documents) != 1:
                return self.json({"code": 400, "message": "exactly one document"})
            pdf = base64.b64decode(documents[0]["dataBase64"], validate=True)
            if not pdf.startswith(b"%PDF-"):
                return self.json({"code": 400, "message": "not a PDF"})
            tran_id = str(uuid.uuid4())
            with lock:
                transactions[tran_id] = {
                    "tranId": tran_id,
                    "refTranId": str(data.get("refTranId", "")),
                    "credentialId": mine,
                    "notifyUrl": data.get("notifyUrl"),
                    "description": str(data.get("description", ""))[:200],
                    "name": documents[0].get("name") or "document.pdf",
                    "pdf": pdf,
                    "status": PENDING,
                    "createdAt": time.time(),
                }
            if AUTO_APPROVE:
                threading.Thread(target=decide, args=(tran_id, True), daemon=True).start()
            return self.json({"code": 0, "content": {"tranId": tran_id}})
        if path == "/csc/credentials/gettraninfo":
            with lock:
                expire_old()
                tran = transactions.get(str(data.get("tranId", "")))
            if not tran or tran["credentialId"] != mine:
                return self.json({"code": 404, "message": "transaction not found"})
            return self.json({"code": 0, "content": tran_public(tran)})
        self.json({"code": 404}, 404)

    def app(self):
        with lock:
            expire_old()
            pending = [t for t in transactions.values() if t["status"] == PENDING]
        cards = []
        for tran in sorted(pending, key=lambda t: t["createdAt"]):
            meta, _, cert = user_signer(tran["credentialId"])
            tid = html.escape(tran["tranId"])
            cards.append(f"""<div class="card">
<p><strong>{html.escape(meta['displayName'])}</strong> yêu cầu ký:
{html.escape(tran['description'])} ({len(tran['pdf']) // 1024} KB)</p>
<p class="muted">Mã giao dịch <code>{tid}</code><br>Vân tay chứng thư <code>{fingerprint(cert)}</code></p>
<form method="post" action="/app/{tid}/approve" style="display:inline"><button>Xác nhận ký</button></form>
<form method="post" action="/app/{tid}/reject" style="display:inline"><button>Từ chối</button></form>
</div>""")
        body = "<h1>Ứng dụng SmartCA (giả lập)</h1>"
        body += "".join(cards) or "<p>Không có yêu cầu ký nào đang chờ.</p>"
        body += '<p class="muted">Trang tự làm mới mỗi 3 giây.</p><script>setTimeout(()=>location.reload(),3000)</script>'
        self.html(page("Ứng dụng SmartCA (giả lập)", body))

    def app_decide(self, path: str):
        match = re.fullmatch(r"/app/([0-9a-f-]{36})/(approve|reject)", path)
        if match:
            decide(match.group(1), match.group(2) == "approve")
        self.send(303, b"", "text/plain", {"Location": "/app"})


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    print(f"SmartCA GIẢ LẬP chạy tại http://{HOST}:{PORT}  (app xác nhận: /app)")
    print(f"Trust root cho backend: {(DATA / 'ca.pem').resolve()}")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
