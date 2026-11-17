import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(
  new URL("../src/lib/dispute-api.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;

const previewSource = readFileSync(
  new URL(
    "../src/components/common/disputes/AuthenticatedEvidencePreview.tsx",
    import.meta.url,
  ),
  "utf8",
);
const compiledPreview = ts.transpileModule(previewSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.React,
  },
}).outputText;

function loadDisputeApi(overrides = {}) {
  const exports = {};
  const fetchCalls = [];
  const revokedUrls = [];
  let objectCounter = 0;

  const mockFetch = async (url, init) => {
    fetchCalls.push({ url, init });
    return {
      ok: true,
      status: 200,
      headers: {
        get: (name) =>
          name.toLowerCase() === "content-type"
            ? overrides.contentType || "image/png"
            : null,
      },
      blob: async () => ({
        type: overrides.contentType || "image/png",
        size: 8,
      }),
    };
  };

  const sandbox = {
    exports,
    process: {
      env: {
        NEXT_PUBLIC_API_URL:
          overrides.apiUrl ?? "http://localhost:3001/api",
      },
    },
    URL,
    fetch: overrides.fetch || mockFetch,
    setTimeout: overrides.setTimeout || (() => 0),
    ...overrides,
  };

  // Preserve native URL constructor while adding createObjectURL / revokeObjectURL
  sandbox.URL = class extends URL {};
  sandbox.URL.createObjectURL = () => `blob:mock-${++objectCounter}`;
  sandbox.URL.revokeObjectURL = (u) => revokedUrls.push(u);

  runInNewContext(compiled, sandbox);
  return { exports, fetchCalls, revokedUrls };
}

function loadEvidencePreview() {
  const exports = {};
  const cjsModule = { exports };
  const stubs = {
    react: {
      __esModule: true,
      default: { createElement: () => null },
      useEffect: () => {},
      useState: () => [null, () => {}],
    },
    "lucide-react": new Proxy({}, { get: () => () => null }),
    sonner: { toast: { error: () => {} } },
    "@/lib/dispute-api": {
      fetchAuthenticatedEvidenceBlob: async () => ({}),
      isProtectedEvidenceUrl: () => false,
      openAuthenticatedEvidence: async () => {},
      resolveEvidenceUrl: (u) => u || "",
    },
  };
  runInNewContext(compiledPreview, {
    exports,
    module: cjsModule,
    require: (id) => {
      if (id in stubs) return stubs[id];
      throw new Error(`Unexpected require in AuthenticatedEvidencePreview: ${id}`);
    },
  });
  return cjsModule.exports;
}

test("isProtectedEvidenceUrl identifies backend evidence endpoints and excludes external/data/blob URLs", () => {
  const { exports } = loadDisputeApi();
  const { isProtectedEvidenceUrl, resolveEvidenceUrl } = exports;

  assert.equal(
    resolveEvidenceUrl("123_abc_proof.png"),
    "http://localhost:3001/api/disputes/evidence-file/123_abc_proof.png",
  );
  assert.equal(isProtectedEvidenceUrl("/api/disputes/evidence-file/proof.png"), true);
  assert.equal(
    isProtectedEvidenceUrl("http://localhost:3001/api/disputes/evidence-file/proof.png"),
    true,
  );
  assert.equal(isProtectedEvidenceUrl("123_abc_proof.png"), true);

  assert.equal(
    isProtectedEvidenceUrl("https://proj.supabase.co/storage/v1/object/sign/contracts/a.pdf?token=x"),
    false,
  );
  assert.equal(isProtectedEvidenceUrl("data:image/png;base64,iVBOR"), false);
  assert.equal(isProtectedEvidenceUrl("blob:http://localhost:3000/123"), false);
});

test("fetchAuthenticatedEvidenceBlob sends Bearer token ONLY for protected backend evidence URLs", async () => {
  const { exports, fetchCalls } = loadDisputeApi();
  const { fetchAuthenticatedEvidenceBlob } = exports;

  const protectedRes = await fetchAuthenticatedEvidenceBlob(
    "/api/disputes/evidence-file/proof.png",
    "secret-jwt",
  );
  assert.equal(protectedRes.objectUrl, "blob:mock-1");
  assert.equal(
    fetchCalls[0].url,
    "http://localhost:3001/api/disputes/evidence-file/proof.png",
  );
  assert.equal(fetchCalls[0].init.headers.Authorization, "Bearer secret-jwt");

  const externalRes = await fetchAuthenticatedEvidenceBlob(
    "https://proj.supabase.co/storage/v1/object/sign/contracts/a.pdf?token=x",
    "secret-jwt",
  );
  assert.equal(externalRes.objectUrl, "blob:mock-2");
  assert.equal(fetchCalls[1].init.headers, undefined);

  const contractTpl2Res = await fetchAuthenticatedEvidenceBlob(
    "/api/contracts/template-pdf/user-1/tpl.pdf",
    "secret-jwt",
  );
  assert.equal(contractTpl2Res.objectUrl, "blob:mock-3");
  assert.equal(
    fetchCalls[2].url,
    "http://localhost:3001/api/contracts/template-pdf/user-1/tpl.pdf",
  );
  assert.equal(fetchCalls[2].init.headers.Authorization, "Bearer secret-jwt");

  const contractIdTplRes = await fetchAuthenticatedEvidenceBlob(
    "/api/contracts/contract-uuid/template-pdf",
    "secret-jwt",
  );
  assert.equal(contractIdTplRes.objectUrl, "blob:mock-4");
  assert.equal(
    fetchCalls[3].url,
    "http://localhost:3001/api/contracts/contract-uuid/template-pdf",
  );
  assert.equal(fetchCalls[3].init.headers.Authorization, "Bearer secret-jwt");
});

test("isProtectedContractPdfUrl and isProtectedBackendFileUrl match contract PDF routes and exclude verify/external/smartca/bare", () => {
  const { exports } = loadDisputeApi();
  const { isProtectedContractPdfUrl, isProtectedBackendFileUrl } = exports;

  // Protected contract PDF routes
  assert.equal(isProtectedContractPdfUrl("/api/contracts/template-pdf/tpl.pdf"), true);
  assert.equal(isProtectedContractPdfUrl("/api/contracts/template-pdf/user-123/saved.pdf"), true);
  assert.equal(
    isProtectedContractPdfUrl("http://localhost:3001/api/contracts/template-pdf/user-123/saved.pdf?x=1"),
    true,
  );
  assert.equal(
    isProtectedContractPdfUrl("http://localhost:3001/api/contracts/uuid-1/template-pdf"),
    true,
  );
  assert.equal(isProtectedContractPdfUrl("/api/contracts/uuid-1/scan-page/1"), true);
  assert.equal(isProtectedContractPdfUrl("/contracts/template-pdf/user-123/saved.pdf"), true);

  // Excluded routes / schemes / origins
  assert.equal(isProtectedContractPdfUrl("/api/contracts/verify/HD-1"), false);
  assert.equal(
    isProtectedContractPdfUrl("http://localhost:3001/api/contracts/verify/HD-1"),
    false,
  );
  assert.equal(
    isProtectedContractPdfUrl("https://proj.supabase.co/storage/v1/object/sign/contracts/a.pdf?token=x"),
    false,
  );
  assert.equal(
    isProtectedContractPdfUrl("https://evil.com/api/contracts/template-pdf/tpl.pdf"),
    false,
  );
  assert.equal(
    isProtectedContractPdfUrl("https://evil.com/api/contracts/template-pdf/user-1/tpl.pdf"),
    false,
  );
  assert.equal(isProtectedContractPdfUrl("smartca:doc-123"), false);
  assert.equal(isProtectedContractPdfUrl("tpl.pdf"), false);
  assert.equal(isProtectedContractPdfUrl("data:application/pdf;base64,JVBERi0="), false);
  assert.equal(isProtectedContractPdfUrl("blob:http://localhost:3000/123"), false);

  // Combined helper
  assert.equal(isProtectedBackendFileUrl("/api/disputes/evidence-file/proof.png"), true);
  assert.equal(isProtectedBackendFileUrl("/api/contracts/template-pdf/user-123/saved.pdf"), true);
  assert.equal(isProtectedBackendFileUrl("/api/contracts/verify/HD-1"), false);
  assert.equal(isProtectedBackendFileUrl("https://evil.com/api/contracts/template-pdf/tpl.pdf"), false);

  // Relative NEXT_PUBLIC_API_URL='/api' mode
  const rel = loadDisputeApi({ apiUrl: "/api" }).exports;
  assert.equal(rel.isProtectedContractPdfUrl("/api/contracts/template-pdf/u1/tpl.pdf"), true);
  assert.equal(
    rel.isProtectedContractPdfUrl("https://evil.com/api/contracts/template-pdf/u1/tpl.pdf"),
    false,
  );
});

test("openAuthenticatedBackendFile opens about:blank synchronously for inline PDFs, supports download option, and cleans up on error", async () => {
  const windowOpenCalls = [];
  const popupState = {
    opener: "parent-window",
    replacedUrl: null,
    closed: false,
    location: {
      replace: (u) => {
        popupState.replacedUrl = u;
      },
    },
    close: () => {
      popupState.closed = true;
    },
  };
  const clickedLinks = [];
  const mockDocument = {
    createElement: (tag) => {
      assert.equal(tag, "a");
      const el = {
        href: "",
        download: "",
        target: "",
        rel: "",
        clicked: false,
        removed: false,
        click: () => {
          el.clicked = true;
          clickedLinks.push(el);
        },
        remove: () => {
          el.removed = true;
        },
      };
      return el;
    },
    body: {
      appendChild: () => {},
    },
  };

  let fetchStartedBeforePopup = false;
  const { exports, fetchCalls } = loadDisputeApi({
    contentType: "application/pdf",
    window: {
      open: (url, target, features) => {
        fetchStartedBeforePopup = fetchCalls.length > 0;
        windowOpenCalls.push({ url, target, features });
        return popupState;
      },
    },
    document: mockDocument,
  });

  // 1. Inline protected PDF: opens about:blank BEFORE fetch, nulls opener, replaces location
  await exports.openAuthenticatedBackendFile(
    "/api/contracts/template-pdf/u1/contract.pdf",
    "jwt-123",
    "HD-01.pdf",
  );
  assert.equal(fetchStartedBeforePopup, false);
  assert.equal(windowOpenCalls[0].url, "about:blank");
  assert.equal(windowOpenCalls[0].target, "_blank");
  assert.equal(popupState.opener, null);
  assert.equal(popupState.replacedUrl, "blob:mock-1");
  assert.equal(popupState.closed, false);
  assert.equal(fetchCalls[0].init.headers.Authorization, "Bearer jwt-123");

  // 2. Explicit download: does NOT open about:blank, triggers <a download>
  await exports.openAuthenticatedBackendFile(
    "/api/contracts/template-pdf/u1/contract.pdf",
    "jwt-123",
    "HD-01.pdf",
    { download: true },
  );
  assert.equal(windowOpenCalls.length, 1);
  assert.equal(clickedLinks.length, 1);
  assert.equal(clickedLinks[0].download, "HD-01.pdf");
  assert.equal(clickedLinks[0].href, "blob:mock-2");
  assert.equal(clickedLinks[0].removed, true);

  // 3. Popup blocked fallback: falls back to <a download>
  const blocked = loadDisputeApi({
    contentType: "application/pdf",
    window: { open: () => null },
    document: mockDocument,
  });
  await blocked.exports.openAuthenticatedBackendFile(
    "/api/contracts/uuid/template-pdf",
    "jwt-123",
    "HD-02.pdf",
  );
  assert.equal(clickedLinks.length, 2);
  assert.equal(clickedLinks[1].download, "HD-02.pdf");

  // 4. Fetch error closes opened about:blank popup
  const errPopup = {
    opener: "parent",
    closed: false,
    location: { replace: () => {} },
    close: () => {
      errPopup.closed = true;
    },
  };
  const failing = loadDisputeApi({
    fetch: async () => ({ ok: false, status: 403 }),
    window: { open: () => errPopup },
    document: mockDocument,
  });
  await assert.rejects(
    () =>
      failing.exports.openAuthenticatedBackendFile(
        "/api/contracts/uuid/template-pdf",
        "jwt-123",
        "HD-03.pdf",
      ),
    /403/,
  );
  assert.equal(errPopup.closed, true);

  // 5. External URL: opens directly without fetch or Bearer token
  const extOpens = [];
  const ext = loadDisputeApi({
    window: { open: (u, t, f) => extOpens.push({ u, t, f }) },
    document: mockDocument,
  });
  await ext.exports.openAuthenticatedBackendFile(
    "https://proj.supabase.co/contracts/a.pdf",
    "jwt-123",
    "a.pdf",
  );
  assert.equal(ext.fetchCalls.length, 0);
  assert.deepEqual(extOpens[0], {
    u: "https://proj.supabase.co/contracts/a.pdf",
    t: "_blank",
    f: "noopener,noreferrer",
  });
});

test("isImageEvidenceUrl accurately anchors image extensions and avoids .png.pdf false positives", () => {
  const { isImageEvidenceUrl } = loadEvidencePreview();

  assert.equal(isImageEvidenceUrl("/api/disputes/evidence-file/123_abc_screenshot.png.pdf"), false);
  assert.equal(isImageEvidenceUrl("avatar.jpg.docx"), false);
  assert.equal(isImageEvidenceUrl("contract.pdf"), false);
  assert.equal(isImageEvidenceUrl(""), false);

  assert.equal(isImageEvidenceUrl("proof.png?token=abc"), true);
  assert.equal(isImageEvidenceUrl("proof.webp#view"), true);
  assert.equal(isImageEvidenceUrl("https://cdn.example.com/photo.JPEG?w=100#top"), true);
  assert.equal(isImageEvidenceUrl("data:image/png;base64,AAA"), true);
});

test("case-insensitive URL scheme handling across resolveEvidenceUrl, protected checks, and openAuthenticatedBackendFile", async () => {
  const { exports } = loadDisputeApi();
  const {
    resolveEvidenceUrl,
    isProtectedEvidenceUrl,
    isProtectedContractPdfUrl,
    isProtectedBackendFileUrl,
  } = exports;

  // resolveEvidenceUrl preserves uppercase/mixed-case schemes verbatim (not misclassified as bare filenames)
  assert.equal(
    resolveEvidenceUrl("HTTP://localhost:3001/api/contracts/template-pdf/u/f.pdf"),
    "HTTP://localhost:3001/api/contracts/template-pdf/u/f.pdf",
  );
  assert.equal(
    resolveEvidenceUrl("Https://localhost:3001/api/disputes/evidence-file/proof.png"),
    "Https://localhost:3001/api/disputes/evidence-file/proof.png",
  );
  assert.equal(
    resolveEvidenceUrl("HTTPS://evil.com/api/contracts/template-pdf/u/f.pdf"),
    "HTTPS://evil.com/api/contracts/template-pdf/u/f.pdf",
  );
  assert.equal(resolveEvidenceUrl("DATA:image/png;base64,iVBOR"), "DATA:image/png;base64,iVBOR");
  assert.equal(resolveEvidenceUrl("BLOB:http://localhost:3000/123"), "BLOB:http://localhost:3000/123");
  assert.equal(resolveEvidenceUrl("SMARTCA:doc-123"), "SMARTCA:doc-123");
  assert.equal(resolveEvidenceUrl("smartca:doc-123"), "smartca:doc-123");

  // isProtectedEvidenceUrl handles uppercase/mixed-case schemes identically to lowercase
  assert.equal(
    isProtectedEvidenceUrl("HTTP://localhost:3001/api/disputes/evidence-file/proof.png"),
    true,
  );
  assert.equal(
    isProtectedEvidenceUrl("HTTPS://evil.com/api/disputes/evidence-file/proof.png"),
    false,
  );
  assert.equal(isProtectedEvidenceUrl("DATA:image/png;base64,iVBOR"), false);
  assert.equal(isProtectedEvidenceUrl("BLOB:http://localhost:3000/123"), false);
  assert.equal(isProtectedEvidenceUrl("SMARTCA:doc-123"), false);
  assert.equal(isProtectedEvidenceUrl("smartca:doc-123"), false);

  // isProtectedContractPdfUrl & isProtectedBackendFileUrl handle uppercase/mixed-case schemes
  assert.equal(
    isProtectedContractPdfUrl("HTTP://localhost:3001/api/contracts/template-pdf/u/f.pdf"),
    true,
  );
  assert.equal(
    isProtectedContractPdfUrl("Http://localhost:3001/api/contracts/uuid-1/template-pdf"),
    true,
  );
  assert.equal(
    isProtectedContractPdfUrl("HTTPS://evil.com/api/contracts/template-pdf/u/f.pdf"),
    false,
  );
  assert.equal(
    isProtectedContractPdfUrl("HTTPS://proj.supabase.co/storage/v1/object/sign/contracts/a.pdf?token=x"),
    false,
  );
  assert.equal(isProtectedContractPdfUrl("DATA:application/pdf;base64,JVBERi0="), false);
  assert.equal(isProtectedContractPdfUrl("BLOB:http://localhost:3000/123"), false);
  assert.equal(isProtectedContractPdfUrl("SMARTCA:doc-123"), false);

  assert.equal(
    isProtectedBackendFileUrl("HTTP://localhost:3001/api/contracts/template-pdf/u/f.pdf"),
    true,
  );
  assert.equal(
    isProtectedBackendFileUrl("HTTPS://evil.com/api/contracts/template-pdf/u/f.pdf"),
    false,
  );
  assert.equal(isProtectedBackendFileUrl("DATA:application/pdf;base64,JVBERi0="), false);
  assert.equal(isProtectedBackendFileUrl("SMARTCA:doc-123"), false);

  const httpsApi = loadDisputeApi({ apiUrl: "HTTPS://api.example.com/api" }).exports;
  assert.equal(
    httpsApi.isProtectedContractPdfUrl("https://api.example.com/api/contracts/template-pdf/u/f.pdf"),
    true,
  );
  assert.equal(
    httpsApi.isProtectedContractPdfUrl("HTTPS://api.example.com/api/contracts/template-pdf/u/f.pdf"),
    true,
  );

  // openAuthenticatedBackendFile routes uppercase protected URL through authenticated fetch,
  // and routes uppercase external/custom schemes directly without fetch or Bearer token
  const popupState = {
    opener: "parent",
    replacedUrl: null,
    closed: false,
    location: { replace: (u) => { popupState.replacedUrl = u; } },
    close: () => { popupState.closed = true; },
  };
  const protectedUpper = loadDisputeApi({
    contentType: "application/pdf",
    window: { open: () => popupState },
    document: { createElement: () => ({ click: () => {}, remove: () => {} }), body: { appendChild: () => {} } },
  });
  await protectedUpper.exports.openAuthenticatedBackendFile(
    "HTTP://localhost:3001/api/contracts/template-pdf/u/f.pdf",
    "jwt-upper",
    "f.pdf",
  );
  assert.equal(
    protectedUpper.fetchCalls[0].url,
    "HTTP://localhost:3001/api/contracts/template-pdf/u/f.pdf",
  );
  assert.equal(protectedUpper.fetchCalls[0].init.headers.Authorization, "Bearer jwt-upper");
  assert.equal(popupState.replacedUrl, "blob:mock-1");

  const directOpens = [];
  const externalUpper = loadDisputeApi({
    window: { open: (u, t, f) => directOpens.push({ u, t, f }) },
    document: { createElement: () => ({ click: () => {}, remove: () => {} }), body: { appendChild: () => {} } },
  });
  await externalUpper.exports.openAuthenticatedBackendFile(
    "HTTPS://proj.supabase.co/contracts/a.pdf",
    "jwt-upper",
    "a.pdf",
  );
  await externalUpper.exports.openAuthenticatedBackendFile(
    "SMARTCA:doc-123",
    "jwt-upper",
    "doc.pdf",
  );
  assert.equal(externalUpper.fetchCalls.length, 0);
  assert.deepEqual(directOpens, [
    { u: "HTTPS://proj.supabase.co/contracts/a.pdf", t: "_blank", f: "noopener,noreferrer" },
    { u: "SMARTCA:doc-123", t: "_blank", f: "noopener,noreferrer" },
  ]);
});
