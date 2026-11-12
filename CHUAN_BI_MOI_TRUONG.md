# Chuẩn bị môi trường tạo tài liệu Use Case trên Windows

Hướng dẫn này giúp cài công cụ để xuất đặc tả Use Case thành Word và xuất sơ đồ Activity/Sequence thành PNG, SVG, draw.io trong dự án SmartRecruit AI. Chỉ cần chuẩn bị môi trường một lần trên mỗi máy.

Sau khi hoàn thành, làm tiếp theo [Hướng dẫn sinh tài liệu và sơ đồ](HUONG_DAN_GEN.md).

## 1. Chuẩn bị thư mục dự án

Nhận bản sao hoặc clone repository SmartRecruit AI về máy. Cần có các thành phần sau:

```text
<thu-muc-du-an>/
└── docs/
    ├── usecase_spec/       # Đặc tả Markdown và nguồn sơ đồ
    └── tools/
        └── usecase_flow/   # Công cụ build và template Word
```

Hai file hướng dẫn không chứa toàn bộ công cụ. Người nhận cần có thư mục dự án, hoặc ít nhất hai thư mục `docs/usecase_spec` và `docs/tools/usecase_flow` được giữ đúng cấu trúc trên.

Để sinh docs, không cần khởi chạy frontend, backend, AI service hay database.

## 2. Cài Python

Tải và cài **Python 3.10 trở lên** từ [trang Python cho Windows](https://www.python.org/downloads/windows/).

Nếu dùng bộ cài có tùy chọn **Add Python to PATH**, hãy chọn tùy chọn này. Cài xong, đóng terminal cũ rồi mở lại PowerShell hoặc terminal của VS Code.

Kiểm tra:

```powershell
python --version
python -m pip --version
```

Cả hai lệnh phải hiện thông tin phiên bản. Các bước tiếp theo dùng cùng lệnh `python` để cài dependency và build.

Nếu `python` không chạy nhưng `py` chạy được, kiểm tra:

```powershell
py -3 --version
```

Sau đó thay `python` bằng `py -3` trong tất cả lệnh của hai hướng dẫn.

## 3. Cài thư viện

Chạy trong PowerShell:

```powershell
python -m pip install --upgrade pip
python -m pip install python-docx playwright
```

| Thư viện | Công dụng |
|---|---|
| `python-docx` | Xuất đặc tả Markdown thành file Word `.docx` |
| `playwright` | Chạy trình duyệt để xuất sơ đồ thành ảnh PNG |

## 4. Tải Chromium cho Playwright

```powershell
python -m playwright install chromium
```

Chờ quá trình tải và cài hoàn tất. Bước này cần Internet. Playwright dùng bản Chromium riêng; Chrome đã cài trên máy không thay thế bước này.

## 5. Kiểm tra môi trường

```powershell
python -c "import docx; import playwright; print('Da cai du thu vien')"
```

Để kiểm tra Chromium có khởi động được:

```powershell
python -c "from playwright.sync_api import sync_playwright; p = sync_playwright().start(); b = p.chromium.launch(); print('Chromium OK'); b.close(); p.stop()"
```

Khi thấy `Da cai du thu vien` và `Chromium OK`, có thể chuyển sang [hướng dẫn gen](HUONG_DAN_GEN.md).

## 6. Công cụ để mở kết quả

| Loại file | Công cụ xem |
|---|---|
| `.docx` | Microsoft Word hoặc [LibreOffice Writer](https://www.libreoffice.org/download/download-libreoffice/) |
| `.png` | Photos hoặc phần mềm xem ảnh |
| `.svg` | Edge, Chrome hoặc trình duyệt khác |
| `.drawio` | [diagrams.net](https://app.diagrams.net/) → mở file từ máy; có thể dùng trực tiếp trên web |

## 7. Lỗi thường gặp

### Không nhận lệnh python hoặc mở Microsoft Store

Mở lại terminal sau khi cài Python. Nếu vẫn lỗi, thử `py -3 --version`. Nếu cả hai lệnh không chạy, kiểm tra lại việc cài Python và cấu hình PATH.

### No module named docx hoặc playwright

Cài bằng đúng Python đang dùng để build:

```powershell
python -m pip install python-docx playwright
```

### Thiếu chrome-headless-shell.exe hoặc Executable doesn't exist

Playwright chưa tải đủ browser hoặc phiên bản browser không khớp. Chạy:

```powershell
python -m playwright install chromium
```

Sau khi cài xong, chạy lại lệnh kiểm tra Chromium ở bước 5 và build lại.
