# Hướng dẫn sinh đặc tả Use Case và sơ đồ

Hướng dẫn này dùng công cụ có sẵn trong SmartRecruit AI để xuất đặc tả Word và sơ đồ Activity/Sequence từ tài liệu nguồn. Ví dụ sử dụng module `resumes` và Use Case `CV-UC-001`.

Trước khi chạy lần đầu, hoàn thành [Chuẩn bị môi trường](CHUAN_BI_MOI_TRUONG.md).

## 1. Mở terminal đúng thư mục

**Tất cả lệnh build trong hướng dẫn này chạy tại thư mục `docs` của dự án.**

Trong VS Code, mở thư mục dự án, chọn **Terminal → New Terminal**. Nếu terminal đang ở gốc dự án, chạy:

```powershell
cd docs
```

Nếu cần chuyển từ vị trí khác, dùng đường dẫn thực tế trên máy. Ví dụ:

```powershell
cd D:\DoAnTotNghiep\Ai-Recruitment-System-Test-Deploy\docs
```

Kiểm tra vị trí hiện tại và file công cụ:

```powershell
Get-Location
Test-Path tools/usecase_flow/build.py
```

Đường dẫn hiện tại phải kết thúc bằng `docs`, và lệnh `Test-Path` phải trả `True`.

## 2. Chuẩn bị tài liệu nguồn

Để xuất đủ đặc tả và hai sơ đồ, mỗi UC cần ba file cùng mã:

```text
usecase_spec/resumes/
├── README.md
├── rules.md
├── use-cases/
│   └── CV-UC-001_tai-cv.md
└── diagrams/
    ├── CV-UC-001_activity.act
    └── CV-UC-001_sequence.seq
```

| File | Nội dung |
|---|---|
| `README.md` | Phạm vi module, danh sách UC và nguồn code đối chiếu |
| `rules.md` | Quy tắc nghiệp vụ và mã rule để tham chiếu |
| `<UC-ID>_<ten>.md` | Mục tiêu, actor, tiền/hậu điều kiện, luồng chính và nhánh phụ |
| `<UC-ID>_activity.act` | Nguồn sơ đồ Activity: hành động, quyết định, nhánh và điểm kết thúc |
| `<UC-ID>_sequence.seq` | Nguồn sơ đồ Sequence: các thành phần và thông điệp trao đổi |

Module `resumes` đã có bộ nguồn mẫu `CV-UC-001`. Khi viết UC mới, đọc [chuẩn đặc tả](../../usecase_spec/STANDARD.md), [quy ước mã](../../usecase_spec/CONVENTIONS.md) và [cú pháp sơ đồ](diagram_gen/SYNTAX.md). Đăng ký mã UC trong [danh mục](../../usecase_spec/00-module.md).

Người viết chuẩn bị nội dung Markdown, `.act` và `.seq` trước khi build. Tool dùng các nguồn này để kết xuất; không tự suy ra Activity/Sequence từ nội dung Markdown.

## 3. Xem đã đủ nguồn chưa

```powershell
python tools/usecase_flow/build.py list
```

Ví dụ kết quả:

```text
module            Use Case            md    act   seq
resumes           CV-UC-001           có    có    có
```

- Ba cột `md`, `act`, `seq` đều là `có`: đủ ba loại nguồn để xuất.
- Cột nào hiện `-`: còn thiếu loại nguồn đó.
- Không thấy UC: kiểm tra vị trí và tên file theo quy ước.

Lệnh `list` liệt kê file thực tế, không liệt kê UC chỉ mới được đăng ký trong danh mục.

## 4. Kiểm tra nội dung nguồn

Kiểm tra module `resumes`:

```powershell
python tools/usecase_flow/build.py check resumes
```

Hoặc kiểm tra riêng một UC:

```powershell
python tools/usecase_flow/build.py check CV-UC-001
```

Nếu báo lỗi, sửa file nguồn theo thông báo rồi kiểm tra lại. Tool kiểm tra cấu trúc Markdown, đánh số bước, mã tham chiếu và cú pháp sơ đồ. Người viết vẫn cần đối chiếu các luồng và quy tắc với nghiệp vụ/code hiện tại.

## 5. Sinh tài liệu và sơ đồ

Build tất cả nguồn trong module `resumes`:

```powershell
python tools/usecase_flow/build.py build resumes
```

Hoặc chỉ build một UC:

```powershell
python tools/usecase_flow/build.py build CV-UC-001
```

Để build tất cả module có nguồn:

```powershell
python tools/usecase_flow/build.py build
```

Tool kiểm tra nguồn được chọn trước khi xuất. Khi đủ dependency, tool sinh ảnh PNG trước rồi chèn vào Word.

## 6. Lấy và kiểm tra kết quả

Với UC mẫu, đầu ra tính từ thư mục `docs` nằm tại:

```text
build/usecase-flow/resumes/CV-UC-001/
├── CV-UC-001_tai-cv.docx
├── CV-UC-001_activity.drawio
├── CV-UC-001_activity.svg
├── CV-UC-001_activity.png
├── CV-UC-001_sequence.drawio
├── CV-UC-001_sequence.svg
└── CV-UC-001_sequence.png
```

Mở Word để kiểm tra nội dung, bảng và hai ảnh sơ đồ. Mở PNG/SVG để kiểm tra chữ, đường nối và nhánh. Đối chiếu Activity và Sequence với cùng luồng trong đặc tả.

Nếu cần sửa, chỉnh nguồn trong `usecase_spec`, sau đó chạy lại `check` và `build`. File trong `build` được sinh tự động và có thể bị ghi đè ở lần chạy sau.

## 7. Các lệnh tùy chọn

Chỉ sinh sơ đồ:

```powershell
python tools/usecase_flow/build.py build resumes --only diagrams
```

Chỉ xuất Word, dùng ảnh PNG đã có từ lần build trước:

```powershell
python tools/usecase_flow/build.py build resumes --only docx
```

Chỉ sinh sơ đồ SVG/draw.io, bỏ PNG và không cần Chromium:

```powershell
python tools/usecase_flow/build.py build resumes --only diagrams --no-png
```

## 8. Lỗi thường gặp

### Can't open file hoặc No such file or directory

Kiểm tra thư mục hiện tại. Khi đã đứng trong `docs`, đường dẫn lệnh bắt đầu bằng `tools/`, không thêm `docs/` lần nữa:

```powershell
python tools/usecase_flow/build.py list
```

### Thiếu Chromium hoặc chrome-headless-shell.exe

```powershell
python -m playwright install chromium
python tools/usecase_flow/build.py build resumes
```

### Word được tạo nhưng chưa có ảnh Activity/Sequence

Kiểm tra log build và hai file `.png` trong thư mục đầu ra. Nếu quá trình xuất PNG lỗi, xử lý lỗi đó rồi chạy lại lệnh build đầy đủ. `--only docx` dùng ảnh đã có, không tự sinh ảnh mới.

### Không thấy module hoặc mã UC

Chạy `list` để xem nguồn hiện có. Tên module là tên thư mục, ví dụ `resumes`; mã UC viết đầy đủ, ví dụ `CV-UC-001`.

## 9. Các lệnh dùng thường xuyên

Sau khi chuẩn bị môi trường và đứng tại `docs`, chạy theo thứ tự; chỉ build khi bước kiểm tra đã thành công:

```powershell
python tools/usecase_flow/build.py list
python tools/usecase_flow/build.py check resumes
python tools/usecase_flow/build.py build resumes
```
