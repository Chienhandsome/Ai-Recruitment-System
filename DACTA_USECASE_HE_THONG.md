# PHẦN 3: PHÂN TÍCH VÀ ĐẶC TẢ YÊU CẦU HỆ THỐNG
## HỆ THỐNG TUYỂN DỤNG TÍCH HỢP AI (AI RECRUITMENT SYSTEM)

---

### 3.1. Danh sách các Tác nhân trong Hệ thống (Actors Definition)

> **Quy ước chuẩn UML**: Tác nhân (Actor) trong hệ thống **chỉ bao gồm các nhóm người dùng (User) trực tiếp tương tác với ranh giới hệ thống**. Các thành phần công nghệ bên dưới như Cơ sở dữ liệu (PostgreSQL), Hàng đợi tin nhắn (RabbitMQ), Máy chủ lưu trữ (Supabase Storage) hay Mô hình AI (Gemini LLM) là **các thành phần kiến trúc nội bộ của Hệ thống (System Internals)**, không đóng vai trò là Tác nhân.

| STT | Tác nhân (Actor) | Vai trò trong hệ thống | Mô tả trách nhiệm và phạm vi tương tác |
| :---: | :--- | :--- | :--- |
| 1 | **Khách vãng lai (Guest)** | Người dùng chưa xác thực | Người dùng truy cập hệ thống nhưng chưa đăng nhập; có quyền xem danh sách tin tuyển dụng công khai và thực hiện đăng ký tài khoản mới. |
| 2 | **Ứng viên (Candidate)** | Người tìm việc làm | Đăng nhập hệ thống, quản lý hồ sơ cá nhân, tải lên tệp CV, nộp đơn ứng tuyển, tham gia phỏng vấn trực tuyến với trợ lý AI, nhận Offer, thực hiện ký số hợp đồng điện tử qua OTP, phản hồi thư mời tuyển dụng và gửi khiếu nại tranh chấp. |
| 3 | **Nhà tuyển dụng (Recruiter / HR)** | Doanh nghiệp tuyển dụng | Đăng nhập hệ thống, soạn thảo tin tuyển dụng và cấu hình trọng số AI Matching, sàng lọc ứng viên, xem điểm số và giải trình AI JD-Fit, săn tìm nhân tài trong Talent Pool, tiêu hao credit mở khóa hồ sơ CV, gửi Offer, ký số hợp đồng lao động, gửi yêu cầu bảo hành nhân sự và gửi khiếu nại tranh chấp. |
| 4 | **Quản trị viên (Admin)** | Quản trị và phân xử | Đăng nhập phân hệ quản trị, quản lý tài khoản người dùng và phân quyền, giám sát các giao dịch tuyển dụng, thẩm định và phê duyệt các yêu cầu bảo hành quyền lợi của doanh nghiệp, phân xử và giải quyết các khiếu nại tranh chấp hợp đồng. |

---

### 3.2. Bảng Tổng hợp Danh mục 8 Use Case Cốt lõi (Core Use Cases Summary)

| Mã Use Case | Tên Use Case | Tác nhân tương tác (User) | Phân hệ chức năng | Mục tiêu cốt lõi của Use Case |
| :---: | :--- | :--- | :--- | :--- |
| **UC-02** | **Đăng nhập hệ thống (User Authentication & RBAC)** | Ứng viên, Nhà tuyển dụng, Quản trị viên | Xác thực & Danh tính | Xác thực danh tính người dùng, bảo vệ phiên làm việc qua JWT và phân quyền kiểm soát truy cập theo vai trò (RBAC). |
| **UC-07** | **Bóc tách CV tự động bằng AI (Resume Parsing)** | Ứng viên, Nhà tuyển dụng | Quản lý Hồ sơ & CV | Tự động hóa quá trình trích xuất thông tin CV dạng PDF/DOCX (kèm OCR ảnh scan) thành hồ sơ dữ liệu cấu trúc chuẩn hóa. |
| **UC-13** | **Soạn thảo tin tuyển dụng & Cấu hình trọng số AI** | Nhà tuyển dụng | Đăng tin & Quản trị JD | Cho phép thiết lập tiêu chí kỹ năng cốt lõi, yêu cầu bằng chứng năng lực thực tế và tùy biến 4 trọng số AI Matching linh hoạt. |
| **UC-19** | **So khớp hồ sơ & Đánh giá AI Matching đa chiều** | Ứng viên (Kích hoạt), Nhà tuyển dụng (Xem xét) | Sàng lọc & Đánh giá AI | Chấm điểm mức độ phù hợp giữa CV và JD bằng mô hình lai ghép đa tiêu chí, hỗ trợ Fallback cho Fresher và sinh giải trình XAI minh bạch. |
| **UC-25** | **Phỏng vấn tương tác AI & Giám sát gian lận** | Ứng viên | Phỏng vấn trực tuyến | Phỏng vấn thích ứng thông minh bằng giọng nói thời gian thực với trợ lý ảo AI kết hợp giám sát gian lận tự động (AI Proctoring). |
| **UC-28** | **Khám phá Talent Pool & Mở khóa hồ sơ (CV Unlock)** | Nhà tuyển dụng, Ứng viên | Săn nhân tài (Talent Pool) | Cho phép doanh nghiệp tra cứu kho nhân tài ẩn danh, khấu trừ credit để mở khóa thông tin liên hệ và gửi thư mời ứng tuyển trực tiếp. |
| **UC-32** | **Ký số Hợp đồng lao động điện tử qua Email OTP** | Ứng viên, Nhà tuyển dụng | Hợp đồng số & Ký kết | Thực hiện ký kết văn bản hợp đồng pháp lý trực tuyến 2 bên, bảo mật 2 lớp qua Email OTP, đóng dấu băm SHA-256 và lưu vết kiểm toán (Audit Trail). |
| **UC-34** | **Yêu cầu Bảo hành tuyển dụng nhân sự (Warranty Claim)** | Nhà tuyển dụng (Gửi yêu cầu), Quản trị viên (Phê duyệt) | Hậu tuyển dụng & Bảo hành | Bảo vệ quyền lợi doanh nghiệp khi ứng viên bùng việc hoặc nghỉ việc sớm, hệ thống thẩm định và tự động hoàn trả credit mở khóa hồ sơ. |

---

### 3.3. Sơ đồ Use Case Tổng quát của Hệ thống (General Use Case Diagram)

```mermaid
graph LR
    %% TÁC NHÂN BÊN TRÁI
    subgraph LeftActors ["TÁC NHÂN TÌM VIỆC (TRÁI)"]
        direction TB
        Guest["fa:fa-user-circle <b>Khách vãng lai</b><br/>(Guest)"]
        Candidate["fa:fa-user <b>Ứng viên</b><br/>(Candidate)"]
    end

    %% KHUNG HỆ THỐNG Ở GIỮA
    subgraph System ["HỆ THỐNG TUYỂN DỤNG TÍCH HỢP AI (SMART RECRUITMENT SYSTEM)"]
        direction TB

        %% KHỐI ỨNG VIÊN
        subgraph CandArea ["1. Hồ sơ & Ứng tuyển"]
            UC_Register(["Đăng ký tài khoản"])
            UC_BrowseJob(["Tìm kiếm & Xem việc làm"])
            UC_ManageCV(["Quản lý hồ sơ & CV"])
            UC_ApplyJob(["Nộp hồ sơ ứng tuyển"])
            UC_07(["<b>UC-07</b>: Bóc tách CV tự động bằng AI"])
            UC_25(["<b>UC-25</b>: Phỏng vấn tương tác AI"])
        end

        %% TRỤC GIỮA: DÙNG CHUNG, HỢP ĐỒNG & KHIẾU NẠI
        subgraph CenterArea ["2. Hợp đồng số & Hậu tuyển dụng"]
            UC_02(["<b>UC-02</b>: Đăng nhập hệ thống<br/>(Log In & RBAC)"])
            UC_32(["<b>UC-32</b>: Ký số Hợp đồng lao động điện tử"])
            UC_SignOTP(["Xác thực mã OTP ký số"])
            UC_34(["<b>UC-34</b>: Yêu cầu Bảo hành nhân sự"])
            UC_RaiseDispute(["Gửi khiếu nại tranh chấp"])
        end

        %% KHỐI DOANH NGHIỆP
        subgraph RecArea ["3. Đăng tin & Sàng lọc"]
            UC_13(["<b>UC-13</b>: Đăng tin & Cấu hình trọng số AI"])
            UC_ManageApplicants(["Quản lý & Sàng lọc ứng viên"])
            UC_19(["<b>UC-19</b>: So khớp hồ sơ AI Matching"])
            UC_28(["<b>UC-28</b>: Khám phá Talent Pool & Mở khóa CV"])
        end

        %% KHỐI QUẢN TRỊ
        subgraph AdminArea ["4. Phân hệ Quản trị"]
            UC_ManageUsers(["Quản lý người dùng & Phân quyền"])
            UC_ResolveDispute(["Giải quyết tranh chấp & Phê duyệt bảo hành"])
        end
    end

    %% TÁC NHÂN BÊN PHẢI
    subgraph RightActors ["TÁC NHÂN DOANH NGHIỆP & QUẢN TRỊ (PHẢI)"]
        direction TB
        Recruiter["fa:fa-user-tie <b>Nhà tuyển dụng</b><br/>(Recruiter)"]
        Admin["fa:fa-user-shield <b>Quản trị viên</b><br/>(Admin)"]
    end

    %% LIÊN KẾT TÁC NHÂN TRÁI
    Guest --> UC_Register
    Guest --> UC_BrowseJob

    Candidate --> UC_BrowseJob
    Candidate --> UC_ManageCV
    Candidate --> UC_07
    Candidate --> UC_ApplyJob
    Candidate --> UC_25
    Candidate --> UC_32
    Candidate --> UC_RaiseDispute

    %% LIÊN KẾT TÁC NHÂN PHẢI
    UC_13 <-- Recruiter
    UC_ManageApplicants <-- Recruiter
    UC_19 <-- Recruiter
    UC_28 <-- Recruiter
    UC_32 <-- Recruiter
    UC_34 <-- Recruiter
    UC_RaiseDispute <-- Recruiter

    UC_ManageUsers <-- Admin
    UC_ResolveDispute <-- Admin

    %% QUAN HỆ INCLUDE TRỎ VỀ TÂM ĐIỂM LOG IN
    UC_ManageCV -.->|"<<include>>"| UC_02
    UC_ApplyJob -.->|"<<include>>"| UC_02
    UC_32 -.->|"<<include>>"| UC_02
    UC_13 -.->|"<<include>>"| UC_02
    UC_ManageApplicants -.->|"<<include>>"| UC_02
    UC_ManageUsers -.->|"<<include>>"| UC_02

    %% QUAN HỆ EXTEND & INCLUDE
    UC_07 -.->|"<<extend>> (Khi tải tệp CV)"| UC_ManageCV
    UC_25 -.->|"<<extend>> (Khi Job bật vòng AI)"| UC_ApplyJob
    UC_19 -.->|"<<include>>"| UC_ManageApplicants
    UC_32 -.->|"<<include>>"| UC_SignOTP
    UC_34 -.->|"<<extend>> (Ứng viên nghỉ trước hạn)"| UC_32

    %% STYLING PASTEL
    style UC_02 fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#14532D
    style UC_32 fill:#F3E8FF,stroke:#9333EA,stroke-width:2px,color:#581C87
    style UC_SignOTP fill:#FAF5FF,stroke:#A855F7,stroke-width:1px,color:#581C87
    style UC_34 fill:#FAF5FF,stroke:#A855F7,stroke-width:1.5px,color:#581C87
    style UC_RaiseDispute fill:#FAF5FF,stroke:#A855F7,stroke-width:1px,color:#581C87

    style UC_Register fill:#EFF6FF,stroke:#3B82F6,stroke-width:1.5px,color:#1E3A8A
    style UC_BrowseJob fill:#EFF6FF,stroke:#3B82F6,stroke-width:1.5px,color:#1E3A8A
    style UC_ManageCV fill:#DBEAFE,stroke:#2563EB,stroke-width:1.5px,color:#1E3A8A
    style UC_ApplyJob fill:#DBEAFE,stroke:#2563EB,stroke-width:1.5px,color:#1E3A8A
    style UC_07 fill:#F0F9FF,stroke:#60A5FA,stroke-width:1.5px,color:#1E3A8A
    style UC_25 fill:#F0F9FF,stroke:#60A5FA,stroke-width:1.5px,color:#1E3A8A

    style UC_13 fill:#FEF3C7,stroke:#D97706,stroke-width:1.5px,color:#78350F
    style UC_ManageApplicants fill:#FDE68A,stroke:#D97706,stroke-width:1.5px,color:#78350F
    style UC_19 fill:#FEF3C7,stroke:#D97706,stroke-width:1.5px,color:#78350F
    style UC_28 fill:#FEF3C7,stroke:#D97706,stroke-width:1.5px,color:#78350F

    style UC_ManageUsers fill:#E0E7FF,stroke:#4F46E5,stroke-width:1.5px,color:#312E81
    style UC_ResolveDispute fill:#E0E7FF,stroke:#4F46E5,stroke-width:2px,color:#312E81
```

---

### 3.4. Đặc tả Chi tiết các Use Case Cốt lõi (Detailed Use Case Specifications)

---

#### 3.4.1. Đặc tả Use Case UC-02: Đăng nhập hệ thống (User Authentication & RBAC)

##### Bảng 3.3. Đặc tả chi tiết Use Case UC-02

| Trường thông tin | Nội dung chi tiết |
| :--- | :--- |
| **Mã Use Case** | **UC-02** |
| **Tên Use Case** | **Đăng nhập hệ thống (User Authentication & RBAC)** |
| **Tác nhân (Actor)** | **Người dùng hệ thống** bao gồm: **Ứng viên (Candidate)**, **Nhà tuyển dụng (Recruiter)**, **Quản trị viên (Admin)** |
| **Mô tả** | Xác thực danh tính người dùng qua biểu mẫu đăng nhập bằng email/mật khẩu hoặc đăng nhập nhanh thông qua tài khoản Google OAuth 2.0; cấp phát phiên làm việc an toàn (JWT) và điều hướng người dùng tới Dashboard tương ứng với vai trò. |
| **Điều kiện trước** | Người dùng đã truy cập trang Đăng nhập (`/login`) và đã kích hoạt tài khoản hợp lệ trên hệ thống. |
| **Điều kiện sau** | Người dùng đăng nhập thành công, hệ thống lưu trữ Token phiên an toàn (HTTP-only Cookie / Secure Storage) và chuyển hướng tới phân hệ tương ứng (`/candidate/dashboard`, `/recruiter/dashboard`, hoặc `/admin/dashboard`). |

###### Luồng sự kiện chính (Main Flow)

| Bước | Hành động của Tác nhân (User Action) | Phản hồi của Hệ thống (System Response) |
| :---: | :--- | :--- |
| 1 | Người dùng truy cập trang Đăng nhập (`/login`). | |
| 2 | | Giao diện hiển thị biểu mẫu xác thực gồm hai trường nhập liệu: Email và Mật khẩu, nút "Đăng nhập", nút "Đăng nhập với Google" và liên kết "Quên mật khẩu?". |
| 3 | Người dùng nhập Email, Mật khẩu và nhấn nút "Đăng nhập" (hoặc chọn "Đăng nhập với Google" để mở cửa sổ cấp quyền OAuth). | |
| 4 | | Giao diện kích hoạt trạng thái xử lý (loading spinner) và gửi yêu cầu xác thực tới máy chủ Backend API. |
| 5 | | Hệ thống tiếp nhận thông tin, kiểm tra tính hợp lệ của mật khẩu đã được mã hóa trong cơ sở dữ liệu. |
| 6 | | Hệ thống kiểm tra trạng thái hoạt động của tài khoản (`status == ACTIVE`). |
| 7 | | Hệ thống truy vấn vai trò được cấp quyền của người dùng trong bảng dữ liệu quyền hạn (`CANDIDATE`, `RECRUITER`, `ADMIN`). |
| 8 | | Hệ thống cấp phát cặp JSON Web Token (Access Token & Refresh Token) chứa thông tin vai trò và định danh an toàn. |
| 9 | | Hệ thống ghi nhận thời điểm đăng nhập gần nhất (`last_login_at`) và điều hướng người dùng về màn hình Dashboard làm việc tương ứng. |

###### Luồng sự kiện phụ / Ngoại lệ (Alternative & Exception Flows)

| Mã luồng | Tình huống ngoại lệ | Hành vi của Tác nhân (User) | Xử lý của Hệ thống (System) |
| :---: | :--- | :--- | :--- |
| **3a** | Dữ liệu nhập không hợp lệ | Người dùng để trống trường thông tin hoặc nhập sai định dạng email | Giao diện hiển thị thông báo lỗi kiểm thực dữ liệu ngay dưới trường nhập liệu tương ứng. |
| **5a** | Sai thông tin xác thực | Người dùng nhập sai email hoặc mật khẩu | Giao diện hiển thị thông báo màu đỏ: "Email hoặc mật khẩu không chính xác"; tăng bộ đếm cảnh báo thử lại. |
| **6a** | Tài khoản bị tạm khóa | Người dùng cố gắng đăng nhập tài khoản vi phạm chính sách | Hệ thống từ chối xác thực với mã HTTP 403 Forbidden; Giao diện hiển thị thông báo: "Tài khoản của bạn đã bị tạm khóa do vi phạm chính sách. Vui lòng liên hệ Admin". |

---

#### 3.4.2. Đặc tả Use Case UC-07: Bóc tách CV tự động bằng AI (Resume Parsing)

##### Bảng 3.4. Đặc tả chi tiết Use Case UC-07

| Trường thông tin | Nội dung chi tiết |
| :--- | :--- |
| **Mã Use Case** | **UC-07** |
| **Tên Use Case** | **Bóc tách CV tự động bằng AI (Resume Parsing & OCR Fallback)** |
| **Tác nhân (Actor)** | **Ứng viên (Candidate)** (người tải lên CV) hoặc **Nhà tuyển dụng (Recruiter)** (người tải hồ sơ ứng viên lên sàn) |
| **Mô tả** | Người dùng tải lên tệp hồ sơ năng lực định dạng PDF hoặc DOCX; hệ thống tiếp nhận, tự động chạy tiến trình trích xuất văn bản thô (kèm cơ chế kích hoạt OCR quang học nhận diện ảnh chụp), sau đó ứng dụng mô hình trí tuệ nhân tạo (LLM) để bóc tách thông tin thành dữ liệu cấu trúc hoàn chỉnh và điền tự động vào hồ sơ. |
| **Điều kiện trước** | Người dùng đã đăng nhập vào hệ thống và đang mở giao diện Quản lý hồ sơ (`/candidate/profile`) hoặc giao diện Thêm hồ sơ mới. |
| **Điều kiện sau** | Toàn bộ thông tin học vấn, kỹ năng, kinh nghiệm và dự án được trích xuất thành công, hiển thị trực quan lên giao diện người dùng và sẵn sàng phục vụ quy trình so khớp việc làm. |

###### Luồng sự kiện chính (Main Flow)

| Bước | Hành động của Tác nhân (User Action) | Phản hồi của Hệ thống (System Response) |
| :---: | :--- | :--- |
| 1 | Người dùng kéo thả hoặc nhấn chọn tệp CV (định dạng PDF/DOCX) để tải lên giao diện hồ sơ. | |
| 2 | | Giao diện kiểm tra tính hợp lệ của tệp (dung lượng <= 5MB, đúng định dạng cho phép) và hiển thị thanh tiến trình tải lên. |
| 3 | | Hệ thống chuyển tệp lên vùng lưu trữ an toàn, khởi tạo bản ghi hồ sơ và phát tín hiệu xử lý bóc tách ngầm qua hàng đợi tin nhắn. |
| 4 | | Hệ thống tự động đọc tệp dữ liệu: Nếu phát hiện tệp scan dạng ảnh có số lượng ký tự văn bản < 100, hệ thống tự động kích hoạt thuật toán nhận dạng ký tự quang học (OCR) để trích xuất toàn bộ chữ tiếng Việt từ hình ảnh. |
| 5 | | Hệ thống đưa nội dung văn bản trích xuất vào mô hình trí tuệ nhân tạo (AI Engine) để phân loại có cấu trúc: Thông tin liên hệ, Học vấn, Kinh nghiệm làm việc, Kỹ năng chuyên môn, Dự án và Chứng chỉ. |
| 6 | | Hệ thống lưu trữ dữ liệu cấu trúc vào cơ sở dữ liệu hồ sơ ứng viên và cập nhật trạng thái CV thành "Đã bóc tách" (`PARSED`). |
| 7 | | Giao diện gửi thông báo tức thời: "Hệ thống đã trích xuất CV thành công!", tự động điền các thông tin đã bóc tách vào các trường dữ liệu trên màn hình. |
| 8 | Người dùng xem lại các trường thông tin được AI điền tự động, thực hiện hiệu chỉnh bổ sung (nếu cần) và nhấn nút "Lưu hồ sơ". | |
| 9 | | Hệ thống lưu các chỉnh sửa của người dùng và hoàn tất cập nhật hồ sơ năng lực. |

###### Luồng sự kiện phụ / Ngoại lệ (Alternative & Exception Flows)

| Mã luồng | Tình huống ngoại lệ | Hành vi của Tác nhân (User) | Xử lý của Hệ thống (System) |
| :---: | :--- | :--- | :--- |
| **2a** | Tệp tải lên không hợp lệ | Người dùng tải lên tệp vượt quá 5MB hoặc sai định dạng (ví dụ: tệp `.exe`, `.zip`) | Giao diện hiển thị cảnh báo đỏ từ chối nhận tệp và hướng dẫn người dùng chọn tệp PDF hoặc DOCX dung lượng dưới 5MB. |
| **4a** | Tệp bị hỏng hoặc đặt mật khẩu bảo vệ | Người dùng tải lên tệp PDF bị khóa mật khẩu bảo mật | Hệ thống phát hiện không thể mở luồng đọc tệp, gửi thông báo lỗi: "Tệp tin bị khóa mật khẩu hoặc hư hỏng. Vui lòng mở khóa tệp và thử lại". |
| **5a** | Dịch vụ AI quá tải | Hệ thống AI tạm thời gặp sự cố kết nối | Hệ thống tự động xếp tệp vào hàng chờ thử lại; nếu quá số lần cho phép, hệ thống thông báo người dùng có thể tạm thời nhập thông tin thủ công trong khi chờ thử lại. |

---

#### 3.4.3. Đặc tả Use Case UC-13: Soạn thảo tin tuyển dụng và Cấu hình Trọng số AI Matching

##### Bảng 3.5. Đặc tả chi tiết Use Case UC-13

| Trường thông tin | Nội dung chi tiết |
| :--- | :--- |
| **Mã Use Case** | **UC-13** |
| **Tên Use Case** | **Soạn thảo tin tuyển dụng và Cấu hình Trọng số AI Matching** |
| **Tác nhân (Actor)** | **Nhà tuyển dụng (Recruiter / HR)** |
| **Mô tả** | Nhà tuyển dụng tạo mới tin tuyển dụng, thiết lập chi tiết các kỹ năng cứng/mềm với mức độ quan trọng (Bắt buộc / Ưu tiên), thiết lập yêu cầu bằng chứng năng lực (Proof of Work), đồng thời tùy biến 4 trọng số AI Matching (Kỹ năng, Thâm niên, Học vấn, Tiêu chí khác) và cài đặt ngưỡng điểm tự động duyệt (Shortlist) và từ chối. |
| **Điều kiện trước** | Nhà tuyển dụng đã đăng nhập thành công và tài khoản doanh nghiệp vẫn còn hạn ngạch tạo tin tuyển dụng trong gói dịch vụ hiện hành. |
| **Điều kiện sau** | Bản ghi tin tuyển dụng kèm danh mục kỹ năng yêu cầu và bảng trọng số AI được lưu trữ thành công với trạng thái "Đã xuất bản" (`PUBLISHED`) hoặc "Bản nháp" (`DRAFT`). |

###### Luồng sự kiện chính (Main Flow)

| Bước | Hành động của Tác nhân (Recruiter) | Phản hồi của Hệ thống (System Response) |
| :---: | :--- | :--- |
| 1 | Nhà tuyển dụng truy cập trang Tạo tin tuyển dụng (`/recruiter/jobs/create`). | |
| 2 | | Giao diện hiển thị biểu mẫu các bước tạo tin chuyên nghiệp (Job Creation Wizard). |
| 3 | Nhà tuyển dụng điền thông tin cơ bản: Chức danh công việc, Phòng ban, Loại hình làm việc (Toàn thời gian, Remote, Hybrid), Khung lương và Số lượng cần tuyển. | |
| 4 | Nhà tuyển dụng thêm danh mục kỹ năng yêu cầu: Chọn từ từ điển kỹ năng chuẩn hóa, gắn nhãn Bắt buộc (`MANDATORY`) hoặc Ưu tiên (`PREFERRED`), thiết lập số năm kinh nghiệm tối thiểu. | |
| 5 | Nhà tuyển dụng thiết lập yêu cầu bằng chứng năng lực thực tế (Tùy chọn Bắt buộc nộp Portfolio, GitHub Code Repo hoặc Case Study). | |
| 6 | Nhà tuyển dụng cấu hình bảng trọng số AI Matching: Kéo các thanh trượt tỷ trọng: Trọng số Kỹ năng (`skillWeight`), Thâm niên (`experienceWeight`), Học vấn (`educationWeight`), Tiêu chí khác (`otherWeight`). | Giao diện tính toán thời gian thực và kiểm tra tổng 4 trọng số luôn bảo đảm bằng chính xác 100%. |
| 7 | Nhà tuyển dụng thiết lập ngưỡng phân loại hồ sơ tự động: Điểm sàn duyệt phỏng vấn tự động (ví dụ: >= 80.0) và Điểm sàn tự động từ chối (ví dụ: < 40.0). | |
| 8 | Nhà tuyển dụng nhấn nút "Xuất bản tin ngay" (hoặc "Lưu bản nháp"). | |
| 9 | | Hệ thống kiểm tra hạn ngạch gói cước doanh nghiệp, sinh mã định danh tin tuyển dụng duy nhất, lưu trữ toàn bộ dữ liệu vào hệ thống và gửi thông báo xuất bản tin thành công. |

###### Luồng sự kiện phụ / Ngoại lệ (Alternative & Exception Flows)

| Mã luồng | Tình huống ngoại lệ | Hành vi của Tác nhân (Recruiter) | Xử lý của Hệ thống (System) |
| :---: | :--- | :--- | :--- |
| **6a** | Tổng 4 trọng số khác 100% | Nhà tuyển dụng điều chỉnh các thanh trượt có tổng tỷ trọng khác 100% | Giao diện hiển thị cảnh báo đỏ và tự động vô hiệu hóa nút xuất bản cho đến khi người dùng cân bằng đúng 100%. |
| **9a** | Hết hạn ngạch đăng tin | Doanh nghiệp đã sử dụng hết số lượng tin được đăng trong tháng | Hệ thống từ chối lưu xuất bản; Giao diện hiển thị hộp thoại thông báo đã hết hạn ngạch kèm nút dẫn hướng nâng cấp gói dịch vụ tuyển dụng. |

---

#### 3.4.4. Đặc tả Use Case UC-19: So khớp hồ sơ và Đánh giá AI Matching đa chiều

##### Bảng 3.6. Đặc tả chi tiết Use Case UC-19

| Trường thông tin | Nội dung chi tiết |
| :--- | :--- |
| **Mã Use Case** | **UC-19** |
| **Tên Use Case** | **So khớp hồ sơ và Đánh giá AI Matching đa chiều (Hybrid Matching & XAI)** |
| **Tác nhân (Actor)** | **Ứng viên (Candidate)** (người nộp hồ sơ kích hoạt đánh giá) và **Nhà tuyển dụng (Recruiter)** (người tiếp nhận và xem kết quả thẩm định) |
| **Mô tả** | Khi ứng viên nộp hồ sơ, hệ thống tự động kích hoạt tiến trình so khớp lai ghép 4 trụ cột giữa CV và JD (Kỹ năng ngữ nghĩa, Thâm niên, Học vấn, Dự án thực tế), kích hoạt thuật toán Fallback bảo đảm quyền lợi cho người mới tốt nghiệp, khống chế trần điểm theo tỷ lệ kỹ năng bắt buộc, tự động sinh văn bản giải trình minh bạch (Explainable AI - XAI) và phân loại tự động hồ sơ cho nhà tuyển dụng xem xét. |
| **Điều kiện trước** | Ứng viên đã nộp đơn ứng tuyển cho một tin tuyển dụng đang mở; Tin tuyển dụng đã được thiết lập đầy đủ tiêu chí kỹ năng và trọng số đánh giá. |
| **Điều kiện sau** | Kết quả đánh giá chi tiết được lưu trữ, hồ sơ được tự động chuyển sang trạng thái phân luồng tương ứng (`SHORTLISTED`, `SCREENING` hoặc `REJECTED`), bảng điểm và giải trình hiển thị trực quan cho Nhà tuyển dụng. |

###### Luồng sự kiện chính (Main Flow)

| Bước | Hành động của Tác nhân (User Action) | Phản hồi của Hệ thống (System Response) |
| :---: | :--- | :--- |
| 1 | Ứng viên xác nhận nộp hồ sơ ứng tuyển vào vị trí công việc. | |
| 2 | | Hệ thống tiếp nhận đơn ứng tuyển, gửi thông điệp kích hoạt tiến trình so khớp AI đánh giá đa chiều. |
| 3 | | Hệ thống thực thi so khớp Kỹ năng: Sử dụng mô hình nhúng ngữ nghĩa chuyên sâu (Semantic Bi-Encoder) tính toán độ tương đồng đối với các kỹ năng đồng nghĩa/liên quan; kiểm tra tỷ lệ đáp ứng kỹ năng bắt buộc và kỹ năng ưu tiên. |
| 4 | | Hệ thống đánh giá Thâm niên & Fallback Dự án: Tính tổng số tháng kinh nghiệm thực tế; nếu ứng viên là sinh viên mới ra trường chưa có thâm niên làm việc, hệ thống tự động kích hoạt cơ chế Fallback: lấy 100% điểm Dự án thực tế thay thế cho điểm kinh nghiệm làm việc nhằm bảo đảm tính công bằng. |
| 5 | | Hệ thống tính toán điểm tổng quát theo đúng bảng trọng số do HR thiết lập; kích hoạt thuật toán khống chế trần điểm (Capping) nếu ứng viên thiếu hụt các kỹ năng cốt lõi bắt buộc. |
| 6 | | Hệ thống ứng dụng mô hình trí tuệ nhân tạo sinh văn bản giải trình minh bạch (XAI) gồm: Lý do cho điểm, Điểm mạnh nổi bật, Khoảng trống cần bồi dưỡng và Bằng chứng cụ thể trích xuất từ CV. |
| 7 | | Hệ thống cập nhật bảng kết quả đánh giá, tự động chuyển trạng thái hồ sơ sang duyệt danh sách phỏng vấn (nếu điểm đạt ngưỡng sàn) và gửi thông báo cho Nhà tuyển dụng. |
| 8 | Nhà tuyển dụng truy cập màn hình Chi tiết ứng viên để xem báo cáo đánh giá. | |
| 9 | | Giao diện hiển thị trực quan biểu đồ mạng nhện 4 trục năng lực, tỷ lệ phần trăm khớp lệnh và văn bản giải trình chi tiết từng tiêu chí. |

###### Luồng sự kiện phụ / Ngoại lệ (Alternative & Exception Flows)

| Mã luồng | Tình huống ngoại lệ | Hành vi của Tác nhân (User) | Xử lý của Hệ thống (System) |
| :---: | :--- | :--- | :--- |
| **3a** | CV hoàn toàn không có thông tin kỹ năng | Ứng viên nộp bản CV sơ sài, trống toàn bộ phần kỹ năng và kinh nghiệm | Hệ thống ghi nhận điểm sàn tối thiểu (0 điểm), tự động sinh nhận xét cảnh báo thiếu dữ liệu thẩm định và xếp hồ sơ vào diện từ chối (`REJECTED`). |
| **6a** | Sự cố sinh văn bản giải trình AI | Mô hình AI gặp trục trặc khi kết xuất câu chữ tự nhiên | Hệ thống tự động kích hoạt cơ chế Fallback sinh bảng nhận xét theo khuôn mẫu quy tắc định sẵn (Rule-based Template) dựa trên điểm số thành phần, bảo đảm không gián đoạn quy trình xem xét của HR. |

---

#### 3.4.5. Đặc tả Use Case UC-25: Thực hiện phỏng vấn tương tác AI thời gian thực và Giám sát gian lận

##### Bảng 3.7. Đặc tả chi tiết Use Case UC-25

| Trường thông tin | Nội dung chi tiết |
| :--- | :--- |
| **Mã Use Case** | **UC-25** |
| **Tên Use Case** | **Thực hiện phỏng vấn tương tác AI thời gian thực & Giám sát gian lận (AI Online Interview)** |
| **Tác nhân (Actor)** | **Ứng viên (Candidate)** |
| **Mô tả** | Ứng viên tham gia một buổi phỏng vấn trực tuyến với trợ lý ảo AI đóng vai trò người phỏng vấn; trợ lý AI phát âm câu hỏi bằng giọng nói tự nhiên thích ứng theo JD và hồ sơ năng lực của ứng viên, phân tích câu trả lời bằng giọng nói/văn bản thời gian thực, đồng thời hệ thống kích hoạt module giám sát gian lận (AI Proctoring) tự động phát hiện hành vi rời màn hình hoặc chuyển tab trình duyệt. |
| **Điều kiện trước** | Nhà tuyển dụng đã kích hoạt vòng phỏng vấn AI cho hồ sơ của ứng viên; Ứng viên đã nhận được liên kết bảo mật có thời hạn và mở trên thiết bị có Camera, Microphone. |
| **Điều kiện sau** | Buổi phỏng vấn kết thúc, toàn bộ biên bản hội thoại (Transcript), điểm số năng lực đa chiều và nhật ký sự kiện giám sát gian lận được đồng bộ về hệ thống để Nhà tuyển dụng đánh giá. |

###### Luồng sự kiện chính (Main Flow)

| Bước | Hành động của Tác nhân (Candidate) | Phản hồi của Hệ thống (System Response) |
| :---: | :--- | :--- |
| 1 | Ứng viên nhấn vào liên kết phỏng vấn bảo mật trên trình duyệt. | |
| 2 | | Giao diện kiểm tra quyền truy cập Camera và Microphone, hiển thị hướng dẫn làm quen và quy tắc phòng phỏng vấn trực tuyến. |
| 3 | Ứng viên nhấn nút "Bắt đầu buổi phỏng vấn". | |
| 4 | | Hệ thống thiết lập kết nối truyền thông thời gian thực với máy chủ phỏng vấn ảo. |
| 5 | | Trợ lý AI chào hỏi, giới thiệu vị trí ứng tuyển và phát câu hỏi tình huống đầu tiên bằng giọng nói tự nhiên (Text-to-Speech) kèm phụ đề chữ. |
| 6 | Ứng viên trả lời thông qua Microphone (hoặc nhập vào khung văn bản phản hồi). | Hệ thống liên tục giám sát trong suốt phiên: Nếu phát hiện ứng viên chuyển tab trình duyệt hoặc khuôn mặt rời khỏi khung hình camera quá 5 giây, hệ thống ghi nhận sự kiện cảnh báo vào nhật ký bảo mật và nhắc nhở trên màn hình. |
| 7 | Ứng viên hoàn tất câu trả lời và nhấn nút "Gửi câu trả lời". | Hệ thống tự động chuyển đổi giọng nói thành văn bản (Speech-to-Text), phân tích nội dung so với yêu cầu công việc và sinh câu hỏi tiếp theo có tính chất gợi mở/chuyên sâu. |
| 8 | Hoàn thành đủ số lượng câu hỏi hoặc hết thời gian quy định. | Trợ lý AI tổng kết buổi phỏng vấn, gửi lời cảm ơn và tự động đóng phiên phỏng vấn. |
| 9 | | Hệ thống tính toán điểm số toàn diện (Chuyên môn, Khả năng giao tiếp, Giải quyết vấn đề), lưu biên bản hội thoại chi tiết và gửi thông báo hoàn tất cho Nhà tuyển dụng. |

###### Luồng sự kiện phụ / Ngoại lệ (Alternative & Exception Flows)

| Mã luồng | Tình huống ngoại lệ | Hành vi của Tác nhân (Candidate) | Xử lý của Hệ thống (System) |
| :---: | :--- | :--- | :--- |
| **2a** | Từ chối cấp quyền Camera/Microphone | Ứng viên chặn quyền truy cập thiết bị trên trình duyệt | Giao diện hiển thị cảnh báo giải thích lý do cần thiết bị và khóa nút vào phòng thi cho đến khi quyền được mở. |
| **6a** | Cố tình vi phạm quy chế phỏng vấn | Ứng viên chuyển tab tra cứu tài liệu quá 5 lần hoặc cố tình tắt camera | Hệ thống tự động kích hoạt gắn cờ đỏ cảnh báo (Red Flag) trong báo cáo thẩm định gửi cho Nhà tuyển dụng. |

---

#### 3.4.6. Đặc tả Use Case UC-28: Săn nhân tài trong Talent Pool và Mở khóa hồ sơ

##### Bảng 3.8. Đặc tả chi tiết Use Case UC-28

| Trường thông tin | Nội dung chi tiết |
| :--- | :--- |
| **Mã Use Case** | **UC-28** |
| **Tên Use Case** | **Khám phá Talent Pool, Mở khóa hồ sơ (CV Unlock) & Gửi thư mời tuyển dụng** |
| **Tác nhân (Actor)** | **Nhà tuyển dụng (Recruiter)** (người tìm kiếm và mở khóa) và **Ứng viên (Candidate)** (người tiếp nhận và phản hồi thư mời) |
| **Mô tả** | Nhà tuyển dụng tìm kiếm các ứng viên chất lượng cao đang mở hồ sơ công khai trong Talent Pool, xem bản tóm tắt năng lực đã được che mờ thông tin liên hệ (Masked Data); tiêu hao credit hạn ngạch của doanh nghiệp để mở khóa xem đầy đủ hồ sơ liên hệ và gửi Thư mời ứng tuyển trực tiếp (Talent Invitation) kèm thông điệp cá nhân hóa. |
| **Điều kiện trước** | Nhà tuyển dụng đã đăng nhập và công ty đang sở hữu gói dịch vụ doanh nghiệp có tính năng truy cập kho nhân tài Talent Pool. |
| **Điều kiện sau** | Dữ liệu liên hệ của ứng viên được mở khóa vĩnh viễn cho công ty đó, hạn ngạch mở khóa của công ty bị trừ 1 credit, thư mời ứng tuyển được gửi thành công đến ứng viên. |

###### Luồng sự kiện chính (Main Flow)

| Bước | Hành động của Tác nhân (User Action) | Phản hồi của Hệ thống (System Response) |
| :---: | :--- | :--- |
| 1 | Nhà tuyển dụng truy cập giao diện Săn nhân tài (`/recruiter/talent-pool`). | |
| 2 | Nhà tuyển dụng sử dụng bộ lọc nâng cao: Tìm kiếm theo Kỹ năng chuyên môn, Số năm kinh nghiệm, Mức lương kỳ vọng, Chế độ làm việc (On-site, Hybrid, Remote) và Trạng thái sẵn sàng nhận việc. | |
| 3 | | Giao diện hiển thị danh sách ứng viên phù hợp dưới dạng thẻ hồ sơ năng lực: Hiển thị tóm tắt chức danh, kỹ năng, thâm niên nhưng che mờ (mask) Họ tên, Số điện thoại, Email và Tệp CV gốc. |
| 4 | Nhà tuyển dụng chọn một ứng viên tiềm năng và nhấn nút "Mở khóa thông tin liên hệ" (Unlock CV). | |
| 5 | | Hệ thống kiểm tra số lượng credit mở khóa hồ sơ còn lại trong gói dịch vụ của công ty. |
| 6 | | Hệ thống thực thi giao dịch trừ 1 lượt credit mở khóa, lưu vết quyền xem vĩnh viễn cho doanh nghiệp và ghi nhận nhật ký sử dụng dịch vụ. |
| 7 | | Giao diện làm mới ngay lập tức, hiển thị công khai: Họ tên đầy đủ, Email, Số điện thoại, liên kết mạng xã hội nghề nghiệp và nút tải CV gốc. |
| 8 | Nhà tuyển dụng nhấn nút "Gửi thư mời ứng tuyển", chọn tin tuyển dụng đang mở của công ty mình và nhập thông điệp mời phỏng vấn. | |
| 9 | | Hệ thống tạo bản ghi thư mời (thời hạn phản hồi 7 ngày) và tự động gửi thông báo đẩy kèm Email tới Ứng viên. |
| 10 | Ứng viên mở thông báo trên giao diện của mình và nhấn nút "Chấp thuận lời mời". | Hệ thống tự động tạo hồ sơ ứng tuyển chính thức cho ứng viên vào tin tuyển dụng đó và chuyển sang quy trình tuyển dụng thông thường. |

###### Luồng sự kiện phụ / Ngoại lệ (Alternative & Exception Flows)

| Mã luồng | Tình huống ngoại lệ | Hành vi của Tác nhân (User) | Xử lý của Hệ thống (System) |
| :---: | :--- | :--- | :--- |
| **5a** | Hết hạn ngạch mở khóa hồ sơ | Nhà tuyển dụng bấm mở khóa khi số dư credit của công ty bằng 0 | Hệ thống từ chối mở khóa; Giao diện hiển thị modal thông báo: "Bạn đã hết lượt mở khóa CV. Vui lòng mua thêm gói credit để tiếp tục liên hệ nhân tài". |
| **10a** | Ứng viên từ chối lời mời | Ứng viên xem xét và nhấn "Từ chối lời mời" kèm lý do | Hệ thống cập nhật trạng thái thư mời thành từ chối và gửi thông báo cập nhật kết quả cho Nhà tuyển dụng. |

---

#### 3.4.7. Đặc tả Use Case UC-32: Ký số Hợp đồng lao động điện tử qua Email OTP

##### Bảng 3.9. Đặc tả chi tiết Use Case UC-32

| Trường thông tin | Nội dung chi tiết |
| :--- | :--- |
| **Mã Use Case** | **UC-32** |
| **Tên Use Case** | **Ký số Hợp đồng lao động điện tử bảo mật 2 lớp qua Email OTP & Audit Trail** |
| **Tác nhân (Actor)** | **Người ký hợp đồng** bao gồm: **Ứng viên (Candidate)** và **Đại diện Nhà tuyển dụng (Recruiter)** |
| **Mô tả** | Thực hiện ký kết văn bản hợp đồng lao động điện tử có giá trị pháp lý giữa hai bên; xác thực danh tính người ký thông qua mã OTP ngẫu nhiên 6 số gửi qua hòm thư điện tử chính chủ, ghi nhận vết kiểm toán pháp lý (Audit Trail: Địa chỉ IP, User Agent trình duyệt, Thời gian ký); nhúng chứng thư chữ ký số vào văn bản PDF, tính toán mã băm mật mã SHA-256 để niêm phong văn bản chống chỉnh sửa và cung cấp mã tra cứu xác minh công khai. |
| **Điều kiện trước** | Ứng viên đã chấp nhận Offer; Nhà tuyển dụng đã khởi tạo bản dự thảo Hợp đồng lao động đầy đủ điều khoản trên hệ thống. |
| **Điều kiện sau** | Cả hai bên hoàn thành ký số, trạng thái hợp đồng chuyển thành "Đã ký kết" (`SIGNED`), tệp PDF hợp đồng được niêm phong lưu trữ vĩnh viễn kèm mã băm SHA-256, và trạng thái hồ sơ ứng viên chuyển sang "Đã tuyển dụng" (`HIRED`). |

###### Luồng sự kiện chính (Main Flow)

| Bước | Hành động của Tác nhân (Người ký) | Phản hồi của Hệ thống (System Response) |
| :---: | :--- | :--- |
| 1 | Người ký (Ứng viên hoặc Đại diện Nhà tuyển dụng) truy cập trang Chi tiết hợp đồng lao động. | |
| 2 | Người ký kiểm tra toàn bộ các điều khoản pháp lý: Vị trí làm việc, Mức lương, Thời hạn hợp đồng, Thời gian thử việc, Chế độ đãi ngộ và Quyền lợi. | |
| 3 | Người ký nhấn nút "Bắt đầu Ký số Hợp đồng". | |
| 4 | | Hệ thống tự động khởi tạo mã xác thực OTP ngẫu nhiên 6 chữ số có hiệu lực trong 10 phút, lưu trữ bảo mật và gửi email thông báo mã OTP đến hòm thư của người ký. |
| 5 | Giao diện mở cửa sổ ký kết: Người ký vẽ chữ ký tay trên khung Canvas điện tử (hoặc tải ảnh chữ ký hợp lệ) và nhập mã OTP 6 số nhận được từ email. | |
| 6 | Người ký nhấn nút "Xác nhận Ký số". | |
| 7 | | Hệ thống tiếp nhận yêu cầu, trích xuất địa chỉ IP thực tế và thông tin thiết bị/trình duyệt của người ký. |
| 8 | | Hệ thống kiểm tra đối soát mã OTP: Xác thực mã khớp đúng, chưa hết thời gian hiệu lực và chưa từng sử dụng trước đó. |
| 9 | | Hệ thống đánh dấu mã OTP đã sử dụng, lưu vết kiểm toán pháp lý (Chữ ký, Địa chỉ IP, Trình duyệt, Thời điểm ký) vào cơ sở dữ liệu hợp đồng. |
| 10 | | Hệ thống kiểm tra: Nếu cả hai bên (Doanh nghiệp và Ứng viên) đều đã hoàn tất ký kết, hệ thống tự động kết xuất văn bản PDF hoàn chỉnh có trang Chứng thư kiểm toán (Audit Certificate), tính mã băm SHA-256 niêm phong tệp, đổi trạng thái hợp đồng thành `SIGNED` và chuyển đơn ứng tuyển sang `HIRED`. |

###### Luồng sự kiện phụ / Ngoại lệ (Alternative & Exception Flows)

| Mã luồng | Tình huống ngoại lệ | Hành vi của Tác nhân (Người ký) | Xử lý của Hệ thống (System) |
| :---: | :--- | :--- | :--- |
| **8a** | Nhập sai mã OTP hoặc OTP hết hạn | Người ký nhập sai mã OTP hoặc nhập sau khi mã đã hết hiệu lực 10 phút | Hệ thống báo lỗi, tăng số lần thử sai; nếu nhập sai quá 3 lần liên tiếp, hệ thống tự động hủy phiên ký và yêu cầu người ký phát sinh mã OTP mới. |
| **10a** | Lỗi tạo văn bản PDF niêm phong | Hệ thống gặp lỗi gián đoạn khi sinh tệp PDF có chứng thư số | Hệ thống ghi log cảnh báo lỗi bảo mật, tạm dừng cập nhật trạng thái hợp đồng và gửi thông báo cảnh báo cho Quản trị viên hỗ trợ kỹ thuật. |

---

#### 3.4.8. Đặc tả Use Case UC-34: Yêu cầu Bảo hành tuyển dụng nhân sự (Warranty Claim)

##### Bảng 3.10. Đặc tả chi tiết Use Case UC-34

| Trường thông tin | Nội dung chi tiết |
| :--- | :--- |
| **Mã Use Case** | **UC-34** |
| **Tên Use Case** | **Gửi yêu cầu Bảo hành tuyển dụng nhân sự (Warranty Claim & Credit Refund)** |
| **Tác nhân (Actor)** | **Nhà tuyển dụng (Recruiter)** (người gửi yêu cầu bồi hoàn) và **Quản trị viên (Admin)** (người thẩm định và ra quyết định phê duyệt) |
| **Mô tả** | Nhà tuyển dụng gửi yêu cầu bảo hành quyền lợi khi ứng viên đã ký hợp đồng nhưng không đến nhận việc (No-Show) hoặc tự ý nghỉ việc sớm trong thời gian bảo hành cam kết (Early Resignation, từ 30 đến 60 ngày); Quản trị viên tiến hành đối soát bằng chứng và phê duyệt hoàn trả credit mở khóa hồ sơ hoặc gia hạn thời gian bảo hộ cho doanh nghiệp. |
| **Điều kiện trước** | Hợp đồng lao động giữa ứng viên và doanh nghiệp đã ở trạng thái "Đã ký kết" (`SIGNED`) và thời điểm phát sinh sự cố vẫn nằm trong thời hạn bảo hành cam kết của hệ thống. |
| **Điều kiện sau** | Yêu cầu bảo hành được Quản trị viên phê duyệt thành công, hợp đồng được ghi nhận trạng thái đã bảo hành, và số lượt credit mở khóa hồ sơ được tự động hoàn trả vào tài khoản của doanh nghiệp. |

###### Luồng sự kiện chính (Main Flow)

| Bước | Hành động của Tác nhân (Recruiter / Admin) | Phản hồi của Hệ thống (System Response) |
| :---: | :--- | :--- |
| 1 | Nhà tuyển dụng truy cập trang Quản lý Hợp đồng lao động (`/recruiter/contracts`). | |
| 2 | Nhà tuyển dụng chọn hợp đồng của ứng viên gặp sự cố và nhấn nút "Yêu cầu Bảo hành Nhân sự" (Warranty Claim). | |
| 3 | Giao diện mở biểu mẫu yêu cầu bảo hành: Nhà tuyển dụng chọn lý do bảo hành (Ứng viên không đến nhận việc - `NO_SHOW`, hoặc Tự ý nghỉ việc sớm - `EARLY_RESIGNATION`), hình thức đền bù mong muốn (Hoàn trả credit mở khóa CV - `CREDIT_REFUND`), tải lên bằng chứng xác thực (email xin thôi việc, biên bản bàn giao) và nhập ghi chú giải trình. | |
| 4 | Nhà tuyển dụng nhấn nút "Gửi yêu cầu bảo hành". | |
| 5 | | Hệ thống kiểm tra điều kiện hợp lệ: Hợp đồng đã ký hợp lệ, chưa từng được yêu cầu bảo hành trước đó và thời điểm yêu cầu vẫn nằm trong chính sách bảo hộ của nền tảng. |
| 6 | | Hệ thống tạo bản ghi yêu cầu bảo hành với trạng thái "Chờ duyệt" (`PENDING`), đánh dấu cờ bảo hành trên hợp đồng và gửi thông báo tiếp nhận tới Quản trị viên. |
| 7 | Quản trị viên truy cập màn hình Quản trị bảo hành (`/admin/warranty-claims`), kiểm tra hồ sơ, đối soát tệp bằng chứng và liên hệ xác minh hai bên (nếu cần). | |
| 8 | Quản trị viên xác nhận thông tin hợp lệ và nhấn nút "Phê duyệt bồi hoàn" (`APPROVED`). | |
| 9 | | Hệ thống thực thi giao dịch cơ sở dữ liệu: Cập nhật yêu cầu bảo hành thành công, tự động hoàn trả +1 lượt credit mở khóa CV vào gói cước của công ty tuyển dụng, ghi log giao dịch bồi hoàn và gửi thông báo xác nhận thành công cho Nhà tuyển dụng. |

###### Luồng sự kiện phụ / Ngoại lệ (Alternative & Exception Flows)

| Mã luồng | Tình huống ngoại lệ | Hành vi của Tác nhân (Recruiter / Admin) | Xử lý của Hệ thống (System) |
| :---: | :--- | :--- | :--- |
| **5a** | Hết hạn bảo hành cam kết | Nhà tuyển dụng gửi yêu cầu sau khi thời hạn bảo hành đã kết thúc | Giao diện tự động vô hiệu hóa nút gửi yêu cầu và hiển thị thông báo đã quá hạn chính sách bảo hộ của hệ thống. |
| **8a** | Bác bỏ yêu cầu bảo hành | Quản trị viên phát hiện bằng chứng không đầy đủ hoặc sai sự thật | Quản trị viên nhấn nút "Từ chối" (`REJECTED`) và nhập lý do bác bỏ; hệ thống cập nhật trạng thái yêu cầu và gửi thông báo giải trình chi tiết cho Nhà tuyển dụng. |
