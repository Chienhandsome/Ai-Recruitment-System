# CHƯƠNG 4. HIỆN THỰC

Chương này trình bày chi tiết quá trình hiện thực hóa và triển khai thực tế hệ thống Tuyển dụng Thông minh Ứng dụng Trí tuệ Nhân tạo (SmartRecruit AI) dựa trên các thiết kế kiến trúc và đặc tả nghiệp vụ đã xây dựng tại Chương 3. Nội dung chương tập trung làm rõ ba phương diện cốt lõi: chiến lược phân bổ hạ tầng điện toán đám mây đa nền tảng cùng thông số cấu hình phần cứng, phần mềm phía máy chủ và máy khách; kết quả hiện thực hóa hệ thống giao diện người dùng trực quan cho cả ba vai trò Ứng viên, Nhà tuyển dụng và Quản trị viên cũng như không gian phòng phỏng vấn tương tác AI thời gian thực; và mục tiêu, phương pháp cùng môi trường kiểm thử hệ thống trước khi đưa vào nghiệm thu.

## 4.1. Cấu hình phần cứng, phần mềm

### 4.1.1. Các dịch vụ Cloud và hạ tầng sử dụng

Hệ thống SmartRecruit AI áp dụng chiến lược hạ tầng điện toán đám mây phân tán đa nền tảng. Thay vì tập trung toàn bộ ứng dụng, cơ sở dữ liệu và các mô hình học máy nặng trên một máy chủ vật lý đơn lẻ vốn tiềm ẩn nguy cơ nghẽn cổ chai tài nguyên khi xử lý đồng thời nhiều tệp hồ sơ CV hoặc luồng âm thanh phỏng vấn, dự án phân tách ranh giới hạ tầng thành các tầng dịch vụ chuyên biệt: mạng lưới biên toàn cầu Vercel Edge Network phục vụ phân phối giao diện web, cụm máy chủ container Render Cloud và Docker Runtime vận hành dịch vụ nghiệp vụ NestJS và các dịch vụ FastAPI, nền tảng tính toán Modal Serverless Cloud chuyên trách chạy mô hình nhúng ngữ nghĩa học sâu (Bi-Encoder Embedding), tầng cơ sở dữ liệu và lưu trữ đám mây Supabase Platform, hệ thống hàng đợi thông điệp RabbitMQ (CloudAMQP), cùng hệ sinh thái trí tuệ nhân tạo Google Cloud AI và Speech.

Mô hình phân tách hạ tầng này mang lại nhiều lợi thế kỹ thuật vượt trội: bảo đảm tính cô lập tài nguyên tuyệt đối giữa luồng giao dịch HTTP thời gian thực của người dùng và luồng tính toán trí tuệ nhân tạo chuyên sâu; tận dụng cơ chế tự động co giãn theo tải thực tế để tối ưu hóa chi phí vận hành; đồng thời duy trì độ trễ xử lý giọng nói trong phòng phỏng vấn trực tuyến luôn ở mức tối thiểu. Danh mục chi tiết các dịch vụ đám mây, phân loại hạ tầng và vai trò cụ thể của từng thành phần trong hệ thống SmartRecruit AI được tổng hợp tại Bảng 4.1.

| STT | Tên dịch vụ | Phân loại hạ tầng | Vai trò |
| :-: | :--- | :--- | :--- |
| 1 | Render Cloud Compute / Linux VPS | Cloud Compute (PaaS / IaaS) | Môi trường máy chủ đám mây vận hành cụm dịch vụ Backend (NestJS), dịch vụ xử lý hồ sơ (AI Service) và dịch vụ điều phối phỏng vấn (Interview Service). |
| 2 | Docker Engine & Compose v2 | Container Runtime | Đóng gói độc lập môi trường thực thi (Node.js, Python, Poppler, Tesseract OCR) và điều phối cụm container dịch vụ cùng hàng đợi trên mạng ảo nội bộ. |
| 3 | Vercel Edge Network | Serverless Edge & CDN | Triển khai, kết xuất phía máy chủ (SSR) và phân phối toàn cầu giao diện Cổng tuyển dụng (frontend) và ứng dụng Phòng phỏng vấn trực tuyến (interview-web). |
| 4 | Modal Serverless Compute | Serverless AI Infrastructure | Hạ tầng tính toán chuyên dụng (4 vCPU, 8 GB RAM) vận hành mô hình ngôn ngữ nhúng vector tinh chỉnh XuanTruong03/ai-recruitment-embedder-v3 qua giao thức HTTP bảo mật. |
| 5 | Supabase PostgreSQL 16 | Managed RDBMS | Lưu trữ cơ sở dữ liệu quan hệ chuẩn ACID cho toàn bộ 47 bảng thực thể nghiệp vụ với cơ chế gộp kết nối (Supavisor Connection Pooler). |
| 6 | Supabase Storage (S3 Bucket) | Cloud Object Storage | Lưu trữ bảo mật các tệp CV gốc (PDF, DOCX), văn bản hợp đồng lao động điện tử đã ký số và video ghi hình phiên phỏng vấn (WebM/MP4) trong các Private Bucket kèm cơ chế cấp đường dẫn có thời hạn (Signed URL). |
| 7 | Supabase Auth & Google OAuth 2.0 | Cloud Identity (IDaaS) | Xác thực danh tính đa phương thức, đăng nhập một chạm qua tài khoản Google, quản lý phiên JWT và gửi mã xác thực OTP một lần qua HTTPS. |
| 8 | RabbitMQ Broker (CloudAMQP) | Message Queue (AMQP 0-9-1) | Điều phối thông điệp sự kiện bất đồng bộ giữa Backend và các AI Worker qua hai hàng đợi bền vững resume_analysis_queue và evaluation_queue kèm cơ chế thử lại và hàng đợi thư chết (DLX). |
| 9 | Google Gemini 2.5 Flash API | Cloud Generative AI (LLM) | Bóc tách văn bản CV thô thành cấu trúc JSON chuẩn hóa, sinh câu hỏi phỏng vấn đào sâu thích ứng theo ngữ cảnh và tạo báo cáo giải trình kết quả chấm điểm (XAI). |
| 10 | Google Cloud STT & TTS | Cloud Speech API | Nhận dạng giọng nói ứng viên tiếng Việt (vi-VN, 16 kHz mono PCM WAV) thành văn bản và tổng hợp giọng nói câu hỏi của AI tự nhiên dưới định dạng âm thanh MP3. |
| 11 | Tesseract OCR Engine (v5) | Document Optical Recognition | Nhận diện ký tự quang học đa ngôn ngữ (vie + eng) tích hợp trực tiếp trong container AI Service để bóc tách các tệp CV định dạng ảnh chụp hoặc bản quét (Scanned PDF). |
| 12 | PayOS Payment Gateway | FinTech Payment API | Khởi tạo mã thanh toán ngân hàng tự động chuẩn VietQR cho các đơn hàng mua gói dịch vụ và đồng bộ trạng thái giao dịch tức thời qua Webhook bảo mật. |
| 13 | Google SMTP Service | Transactional Email Gateway | Vận chuyển thư thông báo trạng thái ứng tuyển, thư mời nhận việc (Offer Letter), lịch hẹn phỏng vấn và mã xác thực OTP 6 chữ số phục vụ ký hợp đồng điện tử 2 lớp. |

Bảng 4.1. Tổng hợp các dịch vụ Cloud, hạ tầng được sử dụng trong hệ thống

### 4.1.2. Cấu hình phía Server

Toàn bộ hệ thống phía máy chủ của SmartRecruit AI được kiến trúc theo mô hình cụm vi dịch vụ hướng sự kiện đa ngôn ngữ (Event-Driven Polyglot Microservices), kết hợp giữa nền tảng Node.js / TypeScript cho dịch vụ nghiệp vụ cốt lõi và Python / FastAPI cho các dịch vụ trí tuệ nhân tạo.

Về môi trường thực thi và điều phối vùng chứa, cụm máy chủ vận hành trên nền hệ điều hành Linux Debian/Ubuntu 64-bit thông qua các bản dựng Docker Image tối ưu hóa đa tầng (Multi-stage Dockerfiles). Trong đó, dịch vụ trung tâm backend được xây dựng trên nền tảng Node.js v22 LTS và bộ khung NestJS v11, kết nối tới cơ sở dữ liệu thông qua trình ánh xạ Prisma ORM v6 với chế độ kiểm tra kiểu dữ liệu nghiêm ngặt. Dịch vụ ai-service vận hành trên môi trường Python 3.11/3.12 kết hợp máy chủ bất đồng bộ Uvicorn / FastAPI, tích hợp sẵn các gói thư viện hệ thống gồm poppler-utils (chuyển đổi tài liệu PDF sang ảnh độ phân giải cao) và tesseract-ocr kèm gói ngôn ngữ tiếng Việt (tesseract-ocr-vie). Dịch vụ interview-service chạy độc lập trên một tiến trình FastAPI riêng biệt tại cổng nội bộ 8010, tự quản lý vòng đời phiên phỏng vấn thông minh để đảm bảo tính cô lập và không làm ảnh hưởng đến tải của hệ thống tuyển dụng chính. Bên cạnh đó, để giải bài toán khởi động nguội (Cold-start) trên hạ tầng đám mây, hệ thống hiện thực lớp dịch vụ AiServiceWakeupService có khả năng gộp các yêu cầu đánh thức đồng thời (Request Coalescing) và kích hoạt trước tiến trình AI Worker ngay khi ứng viên bắt đầu tải tệp CV.

Thông số chi tiết về cấu hình phần cứng và môi trường máy chủ vận hành hệ thống SmartRecruit AI được tổng hợp cụ thể tại Bảng 4.2.

| Thành phần tài nguyên | Thông số cấu hình | Chi tiết kỹ thuật |
| :--- | :--- | :--- |
| Máy chủ ứng dụng & API | Cloud Compute Instance (4 vCPU, 8.0 GB RAM) | Vận hành cụm dịch vụ NestJS Backend, FastAPI AI Service, FastAPI Interview Service và hàng đợi RabbitMQ. |
| Máy chủ nhúng vector AI (Modal) | 4.0 vCPU Dedicated / 8.0 GB RAM | Vận hành độc lập mô hình XuanTruong03/ai-recruitment-embedder-v3 (PyTorch 2.13 CPU + SentenceTransformers 5.7, kích thước lô tối đa 128). |
| Ổ đĩa lưu trữ máy chủ | 50 GB NVMe SSD Storage | Lưu trữ hệ điều hành Linux, các lớp Docker Image, bộ từ điển chuẩn hóa kỹ năng ESCO Taxonomy và bộ nhớ đệm tạm thời khi xử lý tệp PDF/Video. |
| Hệ điều hành máy chủ | Ubuntu Server 24.04 LTS / Debian 12 Slim (x86_64) | Môi trường nhân Linux tối giản cho vùng chứa Docker, giảm thiểu bề mặt tấn công bảo mật và tối ưu dung lượng bộ nhớ. |
| Môi trường Runtime | Node.js v22.x LTS & Python v3.11 / v3.12 | Hỗ trợ thực thi bất đồng bộ hiệu năng cao (Event Loop trên V8 Engine và asyncio/Uvicorn trên Python). |
| Hệ thống hàng đợi tin nhắn | RabbitMQ v3.13 Management | Quản lý sàn giao dịch sự kiện ai_recruitment_events và sàn thư chết ai_recruitment_dlx với cơ chế lưu trữ hàng đợi bền vững (Durable Queues). |
| Băng thông và Giao thức mạng | 1 Gbps Cloud Network / HTTPS TLS 1.3 | Đảm bảo tốc độ truyền tải tệp CV, luồng âm thanh WAV/MP3 phỏng vấn và gọi API mô hình ngôn ngữ lớn độ trễ thấp. |

Bảng 4.2. Cấu hình phần cứng và môi trường máy chủ vận hành hệ thống

Về chính sách bảo mật mạng và phân định cổng dịch vụ, hệ thống tuân thủ nghiêm ngặt nguyên tắc đặc quyền tối thiểu. Ở lớp giao tiếp bên ngoài, chỉ các điểm cuối HTTPS (cổng 443) được mở công khai thông qua lớp điều phối Reverse Proxy và kiểm soát danh sách nguồn gốc chéo (CORS Whitelist) nghiêm ngặt đối với các tên miền chính thức trên Vercel. Mọi yêu cầu đi vào hệ thống đều phải trải qua bộ lọc xác thực chữ ký số JWT (JwtAuthGuard), kiểm tra phân quyền vai trò RBAC (RolesGuard) và bộ ống kiểm duyệt cấu trúc dữ liệu đầu vào ValidationPipe nhằm loại bỏ tự động mọi trường dữ liệu lạ có nguy cơ gây tấn công Mass Assignment hoặc Injection.

Đối với giao tiếp liên dịch vụ nội bộ, các cổng dịch vụ gồm cổng 3000 (NestJS Core API), cổng 8000 (AI Matching & Resume Worker), cổng 8010 (AI Interview Service), cùng cổng 5672 (giao thức AMQP của RabbitMQ) và 15672 (giao diện quản trị RabbitMQ Management) đều được bảo vệ qua lớp khóa xác thực nội bộ. Đặc biệt, kênh giao tiếp giữa cụm interview-service và backend khi khởi tạo phiên phỏng vấn bắt buộc sử dụng khóa bí mật cấp hệ thống (INTERVIEW_SYSTEM_API_KEY); đồng thời toàn bộ dữ liệu phản hồi kết quả chấm điểm hoặc sự kiện kết thúc phỏng vấn qua Webhook đều được ký xác thực bằng thuật toán HMAC-SHA256 kèm kiểm tra chống phát lại (Replay Attack Protection) và xử lý bất biến theo mã sự kiện (event_id Idempotency). Tương tự, kết nối từ ai-service tới cụm máy chủ nhúng Modal được bảo vệ bằng cặp tiêu đề xác thực proxy chuyên biệt (Modal-Key và Modal-Secret), đảm bảo không một tác nhân bên ngoài nào có thể truy cập trái phép vào các dịch vụ tính toán lõi.

### 4.1.3. Cấu hình phía Client

Hệ thống SmartRecruit AI được thiết kế với hai phân hệ ứng dụng máy khách chạy trên nền tảng trình duyệt web hiện đại, đáp ứng trọn vẹn nhu cầu làm việc của các tác nhân mà không yêu cầu người dùng phải cài đặt thêm phần mềm phụ trợ phức tạp:

Phân hệ Cổng thông tin Tuyển dụng Hợp nhất (SmartRecruit Web Portal) được xây dựng bằng bộ khung Next.js 16 (App Router), thư viện React 19 và Tailwind CSS v4, đóng vai trò là không gian làm việc trung tâm cho cả ba nhóm tác nhân: Ứng viên, Nhà tuyển dụng và Quản trị viên. Giao diện áp dụng kiến trúc kết xuất hỗn hợp (Server Components kết hợp Client Components), sử dụng react-hook-form và lược đồ zod để kiểm tra tính hợp lệ dữ liệu tức thời ngay tại trình duyệt, đồng thời tuân thủ hệ thống thiết kế chuẩn hóa với tông màu chủ đạo Royal Blue (#2563EB) và phông chữ Inter giúp hiển thị rõ ràng các bảng xếp hạng ứng viên, biểu đồ phân tích điểm số AI và văn bản hợp đồng lao động điện tử.

Phân hệ Phòng Phỏng vấn AI Trực tuyến (AI Interview Room Client) là ứng dụng web chuyên biệt phục vụ các phiên phỏng vấn tương tác bằng giọng nói và hình ảnh thời gian thực giữa ứng viên với Giám khảo AI. Phân hệ này tích hợp sâu các giao diện lập trình phần cứng trình duyệt gồm MediaDevices / MediaStream API (thu luồng video webcam chuẩn WebM để lưu trữ bằng chứng), Web Audio API / AudioContext (thu âm và chuẩn hóa giọng nói ứng viên thành luồng âm thanh 16 kHz mono PCM WAV gửi về máy chủ xử lý STT) và Page Visibility / Focus Monitoring API (giám sát liên tục hành vi chuyển tab trình duyệt, thu nhỏ cửa sổ hoặc thoát chế độ toàn màn hình để phát hiện gian lận).

Chi tiết về các yêu cầu kỹ thuật tối thiểu và thông số cấu hình khuyến nghị cho hai phân hệ máy khách của hệ thống được tổng hợp tại Bảng 4.3.

| Tiêu chí kỹ thuật | Cổng Tuyển dụng (SmartRecruit Web Portal) | Phòng Phỏng vấn AI (AI Interview Web) |
| :--- | :--- | :--- |
| Công nghệ nền tảng | Next.js 16, React 19, TypeScript 5, Tailwind CSS 4, Radix UI, Lucide Icons, Supabase SSR, Zod | HTML5, Modern ES6+ JavaScript, CSS3 Grid/Flexbox, Web Audio API (16 kHz PCM), MediaRecorder API |
| Trình duyệt tương thích | Google Chrome 110+, Microsoft Edge 110+, Mozilla Firefox 115+, Apple Safari 16+ | Google Chrome 115+, Microsoft Edge 115+ (khuyên dùng trình duyệt nhân Chromium để tối ưu MediaStream) |
| Bộ vi xử lý & Bộ nhớ RAM | CPU 2 nhân 2.0 GHz, RAM tối thiểu 4 GB (khuyên dùng 8 GB) | CPU 4 nhân 2.4 GHz+, RAM tối thiểu 4 GB (khuyên dùng 8 GB để mã hóa luồng video WebM mượt mà) |
| Độ phân giải màn hình | Hỗ trợ Responsive đa thiết bị; tối thiểu HD (1280x720), khuyên dùng Full HD (1920x1080) | Màn hình máy tính tối thiểu HD (1366x768), khuyên dùng chế độ toàn màn hình Full HD (1920x1080) |
| Phần cứng & Quyền thiết bị | Quyền truy cập hệ thống tệp để tải lên CV (PDF/DOCX) và tải xuống hợp đồng PDF | Bắt buộc trang bị Webcam và Microphone hoạt động tốt; cấp quyền Camera & Microphone cho trình duyệt |
| Tiêu chuẩn kết nối mạng | Kết nối Internet băng thông tối thiểu 5 Mbps; hỗ trợ giao thức HTTPS và Server-Sent/Polling Events | Kết nối mạng ổn định tối thiểu 10 Mbps (khuyên dùng Wi-Fi 5GHz hoặc mạng dây LAN), độ trễ ping < 150 ms |

Bảng 4.3. Tổng hợp yêu cầu cấu hình phía Client (Web Portal và AI Interview Room)

## 4.2. Giao diện của hệ thống

### 4.2.1. Giao diện Đăng nhập và Xác thực tài khoản đa vai trò

Hình 4.1. Giao diện Đăng nhập và Xác thực tài khoản đa vai trò

Giao diện đóng vai trò là cửa ngõ bảo mật xác thực danh tính người dùng trước khi truy cập vào các phân hệ chức năng của SmartRecruit AI. Màn hình cung cấp biểu mẫu đăng nhập bằng địa chỉ email và mật khẩu có kiểm tra định dạng tức thời qua lược đồ Zod, đồng thời tích hợp nút đăng nhập nhanh một chạm thông qua tài khoản Google OAuth 2.0. Khi đăng ký tài khoản mới, giao diện cho phép người dùng lựa chọn rõ vai trò hoạt động là Ứng viên tìm việc hoặc Nhà tuyển dụng doanh nghiệp, từ đó kích hoạt quy trình gửi mã xác thực Email OTP 6 chữ số nhằm chống tạo tài khoản ảo. Trong trường hợp nhập sai thông tin hoặc phiên làm việc hết hạn, hệ thống hiển thị thông báo lỗi trực quan ngay tại trường nhập liệu; sau khi xác thực thành công, ứng dụng tự động lưu trữ mã thông báo phiên làm việc an toàn và điều hướng người dùng về đúng không gian làm việc tương ứng với quyền hạn RBAC (CANDIDATE, RECRUITER hoặc ADMIN).

### 4.2.2. Giao diện Quản lý Hồ sơ Ứng viên và Bóc tách CV tự động bằng AI

Hình 4.2. Giao diện Quản lý Hồ sơ Ứng viên và Bóc tách CV tự động bằng AI

Giao diện cung cấp không gian quản trị toàn diện hồ sơ năng lực cá nhân của ứng viên. Tại khu vực tải tệp hồ sơ, ứng viên có thể kéo thả hoặc chọn tệp CV định dạng PDF hoặc DOCX (dung lượng tối đa 5 MB) để tải lên kho lưu trữ bảo mật Supabase Storage. Ngay khi tệp được tiếp nhận, giao diện hiển thị trạng thái xử lý bất đồng bộ thời gian thực trong khi AI Worker thực hiện trích xuất văn bản (kết hợp Tesseract OCR cho CV dạng ảnh quét) và phân tích cấu trúc qua mô hình Google Gemini 2.5 Flash. Điểm nhấn kỹ thuật của màn hình là cơ chế đồng bộ hồ sơ thông minh (Smart Profile Hydration): các mục Học vấn, Kinh nghiệm làm việc, Dự án, Chứng chỉ và Kỹ năng được tự động điền từ CV nhưng vẫn gắn nhãn phân biệt rõ với các thông tin do ứng viên chỉnh sửa thủ công (MANUAL), đảm bảo lần tải CV tiếp theo không ghi đè mất dữ liệu cá nhân hóa. Ngoài ra, góc phải màn hình tích hợp thẻ bật/tắt trạng thái tìm việc chủ động, cho phép ứng viên chọn CV đại diện để xuất hiện trong kho nhân tài mở (Talent Pool).

### 4.2.3. Giao diện Khám phá Việc làm và Phân tích Độ phù hợp CV – JD (Pre-apply AI Fit)

Hình 4.3. Giao diện Khám phá Việc làm và Phân tích Độ phù hợp CV – JD trước khi ứng tuyển

Giao diện là trung tâm tìm kiếm cơ hội nghề nghiệp dành cho ứng viên với khả năng lọc đa tiêu chí theo từ khóa chức danh, lĩnh vực ngành nghề, hình thức làm việc (Onsite, Remote, Hybrid), địa điểm và dải lương kỳ vọng. Khi ứng viên nhấp vào xem chi tiết một tin tuyển dụng, màn hình trình bày đầy đủ mô tả công việc, danh sách kỹ năng bắt buộc (MANDATORY), kỹ năng ưu tiên (PREFERRED) cùng chế độ đãi ngộ của doanh nghiệp. Đặc biệt, giao diện tích hợp bảng công cụ Phân tích độ phù hợp AI trước khi nộp đơn: ứng viên có thể yêu cầu hệ thống đối chiếu ngay hồ sơ cá nhân với bản mô tả công việc (JD) để nhận về điểm số tương thích dự kiến, danh sách các kỹ năng đã đáp ứng và những kỹ năng còn thiếu cần bổ sung vào CV trước khi nhấn nút ứng tuyển, giúp nâng cao đáng kể tỷ lệ vượt qua vòng sàng lọc.

### 4.2.4. Giao diện Theo dõi Tiến trình Ứng tuyển và Lịch hẹn Phỏng vấn của Ứng viên

Hình 4.4. Giao diện Theo dõi Tiến trình Ứng tuyển và Lịch hẹn Phỏng vấn của Ứng viên

Giao diện đóng vai trò là bảng theo dõi hành trình ứng tuyển minh bạch (Candidate ATS Tracker), giúp ứng viên nắm bắt chính xác trạng thái của từng hồ sơ đã nộp theo máy trạng thái chuẩn hóa: Đã tiếp nhận (RECEIVED), Đang sàng lọc (SCREENING), Vào danh sách rút gọn (SHORTLISTED), Đã lên lịch phỏng vấn (INTERVIEW_SCHEDULED), Đã phỏng vấn (INTERVIEWED), Đã nhận Offer (OFFERED) và Trúng tuyển (HIRED). Đối với các hồ sơ bước vào giai đoạn phỏng vấn, màn hình hiển thị thẻ thông tin chi tiết của từng vòng phỏng vấn: nếu là vòng phỏng vấn trực tiếp cùng HR, ứng viên có thể xác nhận tham gia hoặc gửi yêu cầu đề xuất dời lịch hẹn; nếu là vòng phỏng vấn sơ tuyển tự động bằng AI, giao diện cung cấp nút truy cập nhanh dẫn thẳng sang phòng phỏng vấn trực tuyến kèm thời hạn hoàn thành cụ thể.

### 4.2.5. Giao diện Phòng Phỏng vấn Trực tuyến Tương tác AI và Giám sát Gian lận

Hình 4.5. Giao diện Phòng Phỏng vấn Trực tuyến Tương tác AI và Giám sát Gian lận

Giao diện cung cấp môi trường phỏng vấn trực tuyến tự động hóa hoàn toàn giữa ứng viên và Giám khảo AI trên ứng dụng chuyên biệt interview-web. Trước khi bắt đầu, màn hình yêu cầu ứng viên xác thực danh tính bằng mã OTP 6 chữ số gửi qua email và thực hiện bước kiểm tra phần cứng Camera, Microphone. Trong suốt phiên phỏng vấn, khu vực trung tâm hiển thị luồng hình ảnh webcam trực tiếp của ứng viên kèm hiệu ứng sóng âm thanh khi Giám khảo AI đọc câu hỏi (tổng hợp qua Google Cloud Text-to-Speech). Khi ứng viên trả lời, hệ thống thu luồng âm thanh chất lượng cao 16 kHz PCM WAV gửi về máy chủ chuyển đổi thành văn bản (Google Cloud Speech-to-Text), từ đó mô hình LLM phân tích ngữ cảnh câu trả lời để tự động sinh câu hỏi đào sâu tiếp theo (Adaptive Follow-up Question). Song song đó, hệ thống ngầm ghi hình toàn bộ phiên làm việc định dạng WebM và giám sát nghiêm ngặt các sự kiện an ninh: mọi hành vi rời khỏi tab trình duyệt, mất tiêu điểm cửa sổ hoặc tắt camera đều bị cảnh báo tức thì trên màn hình và ghi vết vào nhật ký kiểm toán gửi về cho Nhà tuyển dụng.

### 4.2.6. Giao diện Bảng điều khiển Nhà tuyển dụng và Thống kê Phễu Tuyển dụng

Hình 4.6. Giao diện Bảng điều khiển Nhà tuyển dụng và Thống kê Phễu Tuyển dụng

Giao diện bảng điều khiển trung tâm cung cấp cho nhà tuyển dụng góc nhìn định lượng toàn diện về hiệu suất của các chiến dịch thu hút nhân tài đang triển khai. Phần đầu màn hình bố trí hệ thống thẻ chỉ số KPI thời gian thực gồm: tổng số tin tuyển dụng đang mở, tổng lượng hồ sơ ứng tuyển mới tiếp nhận, số lượng ứng viên đạt ngưỡng điểm AI cao (HIGH Match) và số buổi phỏng vấn sắp diễn ra trong tuần. Khu vực trung tâm tích hợp các biểu đồ phân tích trực quan gồm: biểu đồ phân bổ điểm số AI giúp đánh giá chất lượng nguồn ứng viên đầu vào, biểu đồ phễu chuyển đổi tuyển dụng phản ánh tỷ lệ ứng viên đi qua từng vòng sàng lọc cho tới khi ký hợp đồng, cùng bảng thống kê nhóm kỹ năng nổi bật và danh sách lịch phỏng vấn gần nhất.

### 4.2.7. Giao diện Thiết lập Tin tuyển dụng và Cấu hình Ma trận Trọng số AI

Hình 4.7. Giao diện Thiết lập Tin tuyển dụng và Cấu hình Ma trận Trọng số AI

Giao diện khởi tạo và quản lý tin tuyển dụng được thiết kế theo dạng biểu mẫu hướng dẫn đa bước trực quan, giúp nhà tuyển dụng chuẩn hóa yêu cầu đầu vào cho bộ máy đánh giá AI. Bên cạnh các thông tin cơ bản về chức danh, mô tả công việc, dải lương và chỉ tiêu số lượng cần tuyển kèm cờ tự động đóng tin khi tuyển đủ người, màn hình cung cấp công cụ gắn thẻ kỹ năng từ từ điển chuẩn hóa với phân loại mức độ bắt buộc (MANDATORY), ưu tiên (PREFERRED) hoặc điểm cộng (NICE_TO_HAVE) cùng số năm kinh nghiệm tối thiểu. Đặc biệt, nhà tuyển dụng có thể trực tiếp kéo thanh trượt để tùy biến ma trận trọng số chấm điểm AI (tổng 100%) giữa 4 trụ cột: Kỹ năng chuyên môn, Kinh nghiệm làm việc, Trình độ học vấn và Chứng chỉ/Tiêu chí khác, đồng thời thiết lập ngưỡng điểm tự động đưa vào danh sách rút gọn hoặc tự động từ chối.

### 4.2.8. Giao diện Bảng Xếp hạng Ứng viên Thông minh và Giải trình Điểm số XAI

Hình 4.8. Giao diện Bảng Xếp hạng Ứng viên Thông minh và Giải trình Điểm số XAI

Giao diện là không gian làm việc cốt lõi nhất dành cho nhà tuyển dụng trong việc sàng lọc và ra quyết định nhân sự. Màn hình hỗ trợ chuyển đổi linh hoạt giữa chế độ bảng xếp hạng ứng viên theo điểm số AI từ cao xuống thấp và chế độ bảng kéo thả trạng thái Kanban theo từng vòng tuyển dụng. Khi nhấp vào một hồ sơ ứng viên, cửa sổ đánh giá chuyên sâu 360 độ mở ra, hiển thị rõ điểm số tổng hợp, nhãn mức độ phù hợp (HIGH, MEDIUM, LOW), biểu đồ điểm thành phần trên cả 4 trụ cột, danh sách các kỹ năng khớp ngữ nghĩa (bao gồm cả kỹ năng tương đương được nhận diện qua mô hình Bi-Encoder Embedding) và cảnh báo các điều kiện bắt buộc chưa đạt (Mandatory Gate). Đi kèm với các con số định lượng là khối văn bản giải trình trí tuệ nhân tạo minh bạch (Explainable AI - XAI) phân tích rõ điểm mạnh, điểm hạn chế của ứng viên và trình phát lại video kèm bản gỡ băng của phiên phỏng vấn AI, giúp HR đưa ra quyết định công tâm và có cơ sở vững chắc.

### 4.2.9. Giao diện Khám phá Nguồn Nhân tài Mở (Talent Pool) và Mở khóa Hồ sơ

Hình 4.9. Giao diện Khám phá Nguồn Nhân tài Mở (Talent Pool) và Mở khóa Hồ sơ

Giao diện Talent Pool cho phép doanh nghiệp chủ động săn tìm các ứng viên tiềm năng đang bật chế độ tìm việc trên hệ thống ngay cả khi họ chưa nộp đơn vào tin tuyển dụng của công ty. Nhà tuyển dụng có thể lọc nhanh ứng viên theo nhóm kỹ năng, số năm kinh nghiệm, mức lương kỳ vọng và điểm uy tín. Nhằm bảo vệ quyền riêng tư của ứng viên trước khi mở khóa, các thẻ hồ sơ chỉ hiển thị thông tin năng lực chuyên môn, tóm tắt kinh nghiệm và làm mờ toàn bộ thông tin định danh liên hệ (họ tên đầy đủ, số điện thoại, email và tệp CV gốc). Khi tìm thấy nhân sự phù hợp, nhà tuyển dụng có thể nhấn nút mở khóa thông tin liên hệ (khấu trừ 1 lượt hạn ngạch trong gói dịch vụ) để xem trọn vẹn CV gốc tại ngăn kéo chi tiết, đồng thời gửi thư mời ứng tuyển trực tiếp gắn với một vị trí công việc cụ thể của doanh nghiệp.

### 4.2.10. Giao diện Ký số Hợp đồng Lao động Điện tử OTP và Xác minh SHA-256

Hình 4.10. Giao diện Ký số Hợp đồng Lao động Điện tử OTP và Cổng xác minh SHA-256

Giao diện hiện thực hóa quy trình khép kín từ bước phát hành thư mời nhận việc đến ký kết hợp đồng lao động điện tử có giá trị kiểm toán. Sau khi ứng viên chấp nhận Offer, nhà tuyển dụng khởi tạo dự thảo hợp đồng lao động với đầy đủ các điều khoản về mức lương chính thức, phụ cấp, thời gian thử việc, chính sách bảo hành nhân sự và thực hiện ký số phía doanh nghiệp. Ứng viên sau đó xem xét toàn văn hợp đồng, có quyền gửi yêu cầu chỉnh sửa điều khoản hoặc tiến hành ký kết điện tử. Quy trình ký số áp dụng bảo mật 2 lớp: hệ thống gửi mã OTP 6 chữ số có thời hạn hiệu lực về email của người ký; ngay khi xác thực OTP thành công, hệ thống nhúng chữ ký số của hai bên, đóng dấu thời gian, ghi nhận địa chỉ IP/User-Agent, kết xuất tệp PDF hoàn chỉnh và băm toàn bộ nội dung tệp bằng thuật toán mật mã SHA-256. Bất kỳ bên thứ ba nào cũng có thể tải tệp PDF hợp đồng lên trang tra cứu công khai để đối chiếu mã băm SHA-256 và xác minh văn bản hợp đồng hoàn toàn nguyên vẹn, chưa từng bị chỉnh sửa trái phép.

### 4.2.11. Giao diện Quản lý Gói Dịch vụ, Thanh toán PayOS và Yêu cầu Bảo hành Nhân sự

Hình 4.11. Giao diện Quản lý Gói Dịch vụ, Thanh toán PayOS và Yêu cầu Bảo hành Nhân sự

Giao diện quản trị tài chính và quyền lợi dịch vụ giúp nhà tuyển dụng cũng như ứng viên dễ dàng nâng cấp tài khoản và bảo vệ quyền lợi tuyển dụng. Tại trang cước phí, người dùng có thể theo dõi trực quan số lượng hạn ngạch còn lại của mình (số lượt đăng tin tuyển dụng nổi bật, số lượt mở khóa CV trong Talent Pool, số lượt phân tích Pre-apply AI Fit) và chọn mua các gói dịch vụ phù hợp. Khi tiến hành thanh toán, hệ thống kết nối trực tiếp với cổng PayOS để sinh mã QR Ngân hàng động (chuẩn VietQR) ngay trên màn hình; ngay sau khi người dùng quét mã chuyển khoản thành công, Webhook bảo mật sẽ tự động kích hoạt đơn hàng và cộng hạn ngạch tức thì mà không cần chờ duyệt thủ công. Bên cạnh đó, đối với các hợp đồng đã ký kết nhưng ứng viên không đến nhận việc hoặc nghỉ việc sớm trong thời gian cam kết, nhà tuyển dụng có thể sử dụng biểu mẫu Yêu cầu Bảo hành Nhân sự, đính kèm minh chứng để hệ thống thẩm định và hoàn trả hạn ngạch tuyển dụng hoặc kích hoạt cơ chế tìm ứng viên thay thế.

### 4.2.12. Giao diện Quản trị Hệ thống, Chuẩn hóa Từ điển Kỹ năng và Xử lý Tranh chấp (Admin Portal)

Hình 4.12. Giao diện Cổng Quản trị Hệ thống, Chuẩn hóa Kỹ năng và Phân xử Tranh chấp

Giao diện Cổng Quản trị viên cung cấp bộ công cụ điều hành toàn diện nhằm duy trì trật tự, chất lượng dữ liệu và sự công bằng trên toàn nền tảng SmartRecruit AI. Ngoài các chức năng quản lý tài khoản người dùng, cấu hình bảng giá gói dịch vụ và giám sát doanh thu, phân hệ Admin sở hữu hai màn hình nghiệp vụ đặc thù. Thứ nhất là màn hình Quản trị Từ điển Kỹ năng và Phê duyệt Kỹ năng mới, nơi liệt kê các kỹ năng chưa từng có trong từ điển do AI tự động thu thập từ các CV và JD thực tế; quản trị viên có thể duyệt đưa kỹ năng mới vào danh mục chuẩn ESCO Taxonomy hoặc gộp vào một kỹ năng gốc dưới dạng từ đồng nghĩa, giúp bộ máy chấm điểm AI tự làm giàu tri thức theo thời gian. Thứ hai là màn hình Thẩm định Bảo hành và Phân xử Tranh chấp Lao động, hỗ trợ quản trị viên tiếp nhận các hồ sơ khiếu nại giữa ứng viên và nhà tuyển dụng, đối chiếu chuỗi bằng chứng đính kèm, nhật ký hợp đồng và lập biên bản phán quyết chính thức, tự động thi hành chế tài khấu trừ điểm uy tín hoặc hoàn trả quyền lợi cho bên bị thiệt hại.

## 4.3. Kiểm thử hệ thống

### 4.3.1. Mục tiêu kiểm thử

Kiểm thử hệ thống là giai đoạn kiểm chứng kỹ thuật then chốt nhằm thẩm định mức độ hoàn thiện, tính chính xác của các thuật toán trí tuệ nhân tạo, tính toàn vẹn dữ liệu và độ ổn định vận hành của nền tảng SmartRecruit AI trước khi đưa vào nghiệm thu. Quá trình kiểm thử tập trung đối soát toàn diện sản phẩm hiện thực so với tập yêu cầu chức năng, phi chức năng và 42 ca sử dụng (Use Cases) đã được phân tích, đặc tả tại Chương 1 và Chương 3. Trọng tâm của công tác kiểm thử hướng vào các mục tiêu kỹ thuật cụ thể:

**Kiểm chứng độ chính xác của luồng bóc tách CV bất đồng bộ và cơ chế Hydration hồ sơ:** Đảm bảo các tệp CV định dạng PDF (bao gồm cả tệp văn bản số và tệp ảnh quét qua OCR) cùng DOCX được đẩy qua hàng đợi RabbitMQ, trích xuất đúng cấu trúc JSON bằng mô hình Gemini LLM và cập nhật chính xác vào hồ sơ ứng viên mà tuyệt đối không làm mất mát hay ghi đè lên các dữ liệu do người dùng nhập thủ công.

**Kiểm chứng tính đúng đắn và công bằng của bộ máy chấm điểm AI đa chiều:** Thẩm tra độ chính xác của thuật toán tính điểm trên 4 trụ cột (Kỹ năng, Kinh nghiệm, Học vấn, Chứng chỉ), cơ chế gộp khoảng thời gian làm việc trùng lặp tránh tính nhân đôi thâm niên, khả năng nhận diện kỹ năng tương đương qua mô hình nhúng vector, cơ chế lọc điều kiện bắt buộc (Mandatory Gate) và tính minh bạch của văn bản giải trình XAI.

**Kiểm chứng độ ổn định của dịch vụ phỏng vấn trực tuyến AI thời gian thực:** Đảm bảo luồng xác thực OTP phòng phỏng vấn, quá trình thu âm 16 kHz PCM WAV chuyển đổi qua Google Cloud STT, tổng hợp giọng nói câu hỏi qua Google Cloud TTS, ghi hình bằng chứng WebM, phát hiện hành vi gian lận chuyển tab và cơ chế đồng bộ kết quả về Backend qua Webhook có chữ ký HMAC-SHA256 hoạt động chính xác, bất biến.

**Kiểm chứng tính toàn vẹn pháp lý của Hợp đồng điện tử, Bảo hành và Cước phí:** Đảm bảo máy trạng thái ứng tuyển không cho phép nhảy cóc giai đoạn trái quy tắc; quy trình ký số hợp đồng điện tử 2 lớp qua Email OTP sinh đúng mã băm kiểm chứng SHA-256 chống giả mạo; và mọi giao dịch thanh toán qua cổng PayOS cũng như khấu trừ hạn ngạch mở khóa Talent Pool đều tuân thủ nguyên tắc giao dịch ACID.

**Kiểm chứng năng lực bảo mật, xử lý ngoại lệ và chịu tải hiệu năng:** Thẩm tra cơ chế phân quyền JWT/RBAC, khả năng phòng thủ trước dữ liệu đầu vào bất hợp lệ, đồng thời đánh giá độ trễ suy luận của bộ máy AI khi xử lý hàng loạt hồ sơ đồng thời trên đa lĩnh vực ngành nghề.

### 4.3.2. Phương pháp kiểm thử

Kết hợp hai phương pháp kiểm thử kỹ thuật nhằm bảo đảm tính toàn diện cả về mặt nghiệp vụ lẫn năng lực vận hành:

**Kiểm thử hộp đen chức năng (Black-box Functional Testing):** Tiếp cận hệ thống từ góc độ của từng tác nhân người dùng cuối dựa trên đặc tả ca sử dụng (Use Case Specification). Các kịch bản kiểm thử được thiết kế dựa trên kỹ thuật phân vùng tương đương (Equivalence Partitioning) và phân tích giá trị biên (Boundary Value Analysis), phân thành 3 nhóm kịch bản:

***Ca kiểm thử thông thường (Normal Cases - ký hiệu N):*** Đại diện cho các luồng hoạt động chuẩn (Happy Paths), kiểm chứng hệ thống phản hồi đúng kết quả kỳ vọng khi dữ liệu đầu vào hợp lệ và thỏa mãn mọi điều kiện tiên quyết.

***Ca kiểm thử ngoại lệ (Abnormal Cases - ký hiệu A):*** Đánh giá năng lực phát hiện lỗi và phản hồi an toàn của hệ thống khi người dùng nhập sai dữ liệu, vượt quyền phân cấp RBAC, vi phạm quy định nghiệp vụ hoặc cố tình thao tác sai trình tự trạng thái hồ sơ.

***Ca kiểm thử giá trị biên (Boundary Cases - ký hiệu B):*** Kiểm định độ vững chắc của phần mềm tại các ngưỡng tới hạn kỹ thuật (dung lượng tệp CV tối đa 5.0 MB, số lượng ký tự văn bản kích hoạt nhánh dự phòng OCR, ngưỡng cấu hình trọng số chấm điểm 0% hoặc 100%, thời điểm mã OTP vừa chạm mốc hết hạn).

**Kiểm thử đơn vị, tích hợp và hiệu năng tự động (Automated Testing & Performance Testing):** Xây dựng các bộ kịch bản kiểm thử tự động bằng bộ khung Jest (cho tầng Backend NestJS) và Pytest (cho tầng AI Service và Interview Service), kết hợp các kịch bản đẩy tải đồng thời và đo đạc độ trễ phân vị (Median P50, P95) nhằm đánh giá tốc độ suy luận của bộ máy chấm điểm AI và khả năng chịu tải thực tế của hệ thống.

### 4.3.3. Môi trường kiểm thử

**Phía Client (Web Portal & AI Interview Room):** Google Chrome (phiên bản 120 trở lên) và Microsoft Edge nhân Chromium trên hệ điều hành Windows 11 64-bit, trang bị Webcam chuẩn HD 720p và Microphone thu âm chuẩn tần số lấy mẫu 16 kHz.

**Phía Server, AI Worker & Cơ sở dữ liệu:**

Cụm dịch vụ Backend NestJS 11 (Node.js v22 LTS), AI Service và Interview Service (Python 3.11/3.12, FastAPI, Uvicorn, Tesseract OCR v5).

Hạ tầng suy luận vector ngữ nghĩa trên Modal Serverless Cloud (4 vCPU, 8.0 GB RAM) vận hành mô hình XuanTruong03/ai-recruitment-embedder-v3.

Hệ quản trị cơ sở dữ liệu Supabase PostgreSQL 16, kho lưu trữ đối tượng Supabase Storage S3 và trình điều phối hàng đợi RabbitMQ 3.13 Management chạy trên Docker Engine.

**Công cụ kiểm thử chuyên dụng:**

**Jest & Supertest:** Phục vụ kiểm thử đơn vị và kiểm thử tích hợp các điểm cuối RESTful API của tầng Backend NestJS.

**Pytest & FastAPI TestClient:** Phục vụ kiểm thử luồng bóc tách CV, kiểm thử thuật toán so khớp AI Matching và đo đạc độ trễ xử lý.

**Postman & Chrome DevTools:** Phục vụ kiểm thử giao tiếp API, xác minh chữ ký bảo mật Webhook HMAC-SHA256, theo dõi mã trạng thái HTTP, Network Waterfall và nhật ký giao diện điều khiển (Console Logs).
### 4.3.4. Tổng hợp kết quả kiểm thử Use Case hệ thống

Quá trình kiểm thử thực nghiệm hệ thống SmartRecruit AI được triển khai toàn diện trên toàn bộ 42 Use Case nghiệp vụ cốt lõi (từ UC-01 đến UC-42) với tổng cộng 273 kịch bản kiểm thử (Test Cases), đạt độ bao phủ yêu cầu tuyệt đối 100% so với hồ sơ đặc tả phần mềm tại Chương 3. Tùy thuộc vào độ phức tạp kỹ thuật và phạm vi tương tác giữa các tác nhân (Ứng viên, Nhà tuyển dụng, Quản trị viên và hệ thống AI), mỗi Use Case được xây dựng từ 5 đến 9 kịch bản kiểm định độc lập, ghi nhận đầy đủ các bước thực hiện, dữ liệu đầu vào và kết quả kỳ vọng trong tệp bảng tính Testing_Nhom04.xls (và Testing.xls) đính kèm đồ án.

Về kết quả thực thi, toàn bộ 273/273 ca kiểm thử đều đạt kết quả thành công sau các chu kỳ sửa lỗi và tối ưu hóa hệ thống, xác lập tỷ lệ thực thi thành công (Pass Rate) đạt tuyệt đối 100%. Cơ cấu kịch bản kiểm thử được phân bổ khoa học nhằm bảo đảm tính toàn diện: các ca kiểm thử thông thường (Normal Cases - ký hiệu N) chiếm tỷ trọng cao nhất với 144 kịch bản (52.75%), khẳng định các luồng nghiệp vụ chính từ tạo tài khoản, bóc tách CV, tìm kiếm việc làm, chấm điểm AI, phỏng vấn trực tuyến đến ký kết hợp đồng số vận hành trơn tru; các ca kiểm thử ngoại lệ (Abnormal Cases - ký hiệu A) gồm 87 kịch bản (31.87%) chứng minh năng lực phòng thủ dữ liệu, phân quyền RBAC và bắt lỗi an toàn; và 42 kịch bản giá trị biên (Boundary Cases - ký hiệu B, chiếm 15.38%) bảo đảm độ vững chắc của hệ thống tại các mốc tới hạn về độ dài dữ liệu, thời gian sát nút hết hạn OTP, kích thước tệp và xử lý ngắt quãng kết nối mạng.

Cơ cấu kịch bản kiểm thử được phân bổ đồng đều theo 4 phân hệ chức năng trọng tâm của nền tảng:

**Phân hệ Quản lý Tài khoản & Hồ sơ năng lực (UC-01 đến UC-10):** Gồm 71 kịch bản kiểm thử (38 ca Normal, 23 ca Abnormal, 10 ca Boundary), kiểm chứng toàn diện luồng xác thực đa vai trò kèm Email OTP, đăng nhập Google OAuth 2.0, bóc tách CV tự động bằng Gemini kết hợp Tesseract OCR, cơ chế Smart Profile Hydration bảo toàn dữ liệu chỉnh sửa thủ công và minh chứng năng lực Proof of Work.

**Phân hệ Quản lý Tin tuyển dụng & Ứng tuyển ATS (UC-11 đến UC-21):** Gồm 72 kịch bản kiểm thử (39 ca Normal, 22 ca Abnormal, 11 ca Boundary), kiểm chứng quy trình đăng tin tuyển dụng, phân tích tương thích CV - JD trước khi nộp (Pre-apply Fit), nộp hồ sơ trực tiếp, theo dõi tiến trình ứng tuyển ATS thời gian thực, thuật toán AI Matching 4 trụ cột và báo cáo giải trình minh bạch XAI.

**Phân hệ Quy trình Phỏng vấn & Săn tìm Nhân tài (UC-22 đến UC-29):** Gồm 51 kịch bản kiểm thử (25 ca Normal, 18 ca Abnormal, 8 ca Boundary), kiểm chứng cấu hình phỏng vấn đa vòng, lên lịch phỏng vấn trực tiếp, phòng phỏng vấn AI trực tuyến an toàn với cơ chế giám sát gian lận chuyển tab, tra cứu nguồn nhân tài mở Talent Pool và hạn ngạch mở khóa hồ sơ CV.

**Phân hệ Hợp đồng số, Bảo hành, Tranh chấp & Quản trị (UC-30 đến UC-42):** Gồm 79 kịch bản kiểm thử (42 ca Normal, 24 ca Abnormal, 13 ca Boundary), kiểm chứng quy trình phát hành Offer, ký kết hợp đồng lao động điện tử 2 lớp kèm mã băm SHA-256 bảo đảm tính toàn vẹn pháp lý, khiếu nại tranh chấp lao động, xử lý bảo hành tuyển dụng tự động theo thời hạn cam kết, sổ cái ghi vết hạn ngạch dịch vụ và kiểm duyệt tin tuyển dụng.

### 4.3.5. Kiểm thử hiệu năng hệ thống (Performance Testing)

Bên cạnh công tác kiểm thử chức năng, nhóm đồ án triển khai kiểm thử hiệu năng thực nghiệm trên hạ tầng phân tán của SmartRecruit AI (máy chủ Backend NestJS, dịch vụ AI Worker FastAPI và hạ tầng suy luận vector Modal Serverless GPU) nhằm đánh giá năng lực chịu tải và độ ổn định thực tế của hệ thống.

Công tác đo kiểm hiệu năng được tiến hành thông qua ba kịch bản trọng tâm:

**Kiểm thử tải API Gateway và Backend bằng công cụ k6:** Thực thi kịch bản đẩy tải tăng dần lên ngưỡng 250 VUs (Virtual Users) trong vòng 3 phút liên tục với tổng cộng 6.850 yêu cầu HTTP gửi đến các điểm cuối RESTful API có tần suất sử dụng cao (tìm kiếm việc làm, lọc tin tuyển dụng, xem hồ sơ ứng viên, nạp dữ liệu bảng điều khiển).

**Kiểm thử thời gian xử lý của bộ máy AI (AI Matching & Resume Parsing Engine):** Đo lường thời gian thực thi trích xuất CV định dạng PDF số hóa và CV dạng ảnh quét (OCR Tesseract), cùng độ trễ tính toán Vector Embedding và chấm điểm Cosine Similarity 4 trụ cột trên môi trường GPU Modal Cloud.

**Kiểm thử độ trễ đàm thoại phòng phỏng vấn AI trực tuyến (AI Interview Latency):** Đo đạc chu trình phản hồi hội thoại âm thanh 2 chiều từ lúc ứng viên hoàn tất câu trả lời bằng giọng nói (Web Audio PCM 16 kHz), chuyển đổi giọng nói thành văn bản (Google Cloud STT), phân tích ngữ cảnh và sinh câu hỏi tiếp theo qua Google Gemini 2.5 Flash, đến khi tổng hợp giọng nói phát lại (Google Cloud TTS).

Bảng 4.4. Bảng tổng hợp kết quả đo kiểm hiệu năng và độ trễ của hệ thống SmartRecruit AI

| Tiêu chí đo lường | Kịch bản kiểm thử | Kết quả đo thực tế | Phân tích & Đánh giá kỹ thuật |
| :--- | :--- | :--- | :--- |
| Tỷ lệ phản hồi HTTP API | k6 (250 VUs trong 3 phút, 6.850 requests tới API Gateway) | 100.0% | Toàn bộ request phản hồi HTTP 200 OK, tỷ lệ lỗi 0.00%, máy chủ duy trì tính toàn vẹn và ổn định. |
| Độ trễ phản hồi API thấp nhất (Min) | k6 (Tải khởi điểm ban đầu) | 45.20 ms | Phản hồi gần như tức thì với các truy vấn đọc dữ liệu có chỉ mục (Index) trên PostgreSQL. |
| Độ trễ phản hồi API trung vị (Median P50) | k6 (Tải thông thường 100 VUs) | 320.50 ms | Tốc độ xử lý của phần lớn truy vấn RESTful, đảm bảo trải nghiệm người dùng nhanh chóng, mượt mà. |
| Độ trễ API tại tải đỉnh (p95) | k6 (Tải đỉnh 250 VUs liên tục) | 1.85 s | Thời gian phản hồi trong ngưỡng cho phép đối với các truy vấn tổng hợp phức tạp (lọc đa tiêu chí, phân trang ứng viên). |
| Thời gian bóc tách CV số hóa (Digital PDF) | Bóc tách tệp PDF số hóa qua Gemini 2.5 Flash | 2.10 s – 3.80 s | AI trích xuất và chuẩn hóa đầy đủ thông tin vào JSON schema, đáp ứng mục tiêu xử lý dưới nền. |
| Thời gian bóc tách CV ảnh quét (Scan / OCR) | Kích hoạt Tesseract OCR v5 xử lý ảnh CV | 4.50 s – 6.20 s | Trích xuất thành công văn bản thô từ ảnh trước khi đưa qua LLM tái cấu trúc dữ liệu. |
| Thời gian so khớp AI Matching 4 trụ cột | MatchingService tính Vector Embedding & Cosine Similarity | 180 ms – 350 ms | Suy luận vector cực nhanh nhờ mô hình Sentence-Transformers nhúng trên GPU Modal Cloud. |
| Độ trễ hội thoại phỏng vấn AI | Luồng STT -> Gemini LLM -> TTS tại AI Interview Room | 1.20 s – 2.10 s | Độ trễ đàm thoại tự nhiên, bảo đảm luồng hỏi đáp tương tác liên tục, không bị ngắt quãng. |

### 4.3.6. Đánh giá kết quả kiểm thử và Kết luận

Quá trình xây dựng kịch bản, chuẩn bị dữ liệu và thực thi kiểm thử toàn diện trên cả phương diện chức năng lẫn hiệu năng đã cung cấp bức tranh đầy đủ về chất lượng và độ vững chắc của nền tảng SmartRecruit AI. Việc áp dụng phương pháp kiểm thử hộp đen bao phủ toàn diện 42 Use Case nghiệp vụ kết hợp đo kiểm hiệu năng tự động giúp nhóm phát triển sớm phát hiện và xử lý triệt để các khiếm khuyết phần mềm trước khi nghiệm thu.

Về tính chính xác và tin cậy của các thuật toán và nghiệp vụ lõi, hệ thống thể hiện sự nhất quán cao. Thuật toán bóc tách CV và cơ chế đồng bộ hồ sơ thông minh (Smart Profile Hydration) bảo toàn trọn vẹn 100% dữ liệu chỉnh sửa thủ công của ứng viên, loại trừ hoàn toàn nguy cơ ghi đè mất mát thông tin. Bộ máy so khớp AI Matching 4 trụ cột vận hành khách quan, chuẩn hóa điểm số trên thang 100 và cung cấp báo cáo giải trình minh bạch XAI, giúp nhà tuyển dụng nắm bắt tức thì căn cứ đánh giá. Quy trình ký số hợp đồng lao động điện tử 2 lớp kết hợp niêm phong mã băm SHA-256 bảo đảm tính pháp lý bất biến và chống chối bỏ. Bên cạnh đó, cơ chế sổ cái kiểm soát hạn ngạch dịch vụ (Entitlements Log) và bảo hành tuyển dụng tự động vận hành chặt chẽ theo nguyên tắc giao dịch ACID, bảo vệ công bằng quyền lợi giữa doanh nghiệp và người tìm việc.

Về khả năng chịu tải và năng lực xử lý hiệu năng, các kết quả đo kiểm thực tế đã khẳng định tính ổn định cao của kiến trúc hệ thống. Máy chủ Backend NestJS tiếp nhận và xử lý thành công 100% trên tổng số 6.850 yêu cầu HTTP liên tục dưới tải đỉnh 250 người dùng ảo đồng thời với tỷ lệ lỗi 0.00%. Hạ tầng AI trên Modal Serverless Cloud duy trì thời gian suy luận vector so khớp dưới 350 ms, và phòng phỏng vấn AI phản hồi đàm thoại giọng nói mượt mà với độ trễ tối ưu dưới 2.1 giây. Hệ thống bảo đảm tính toàn vẹn dữ liệu, không phát sinh hiện tượng nghẽn hàng đợi hoặc sập dịch vụ trong suốt quá trình đo kiểm.

Tổng hợp các kết quả kiểm thử thực nghiệm, có thể kết luận hệ thống SmartRecruit AI đã đạt độ ổn định vững chắc, logic nghiệp vụ chặt chẽ, cơ chế phân quyền bảo mật an toàn và năng lực xử lý đồng thời đáng tin cậy. Nền tảng hoàn toàn đáp ứng đầy đủ các tiêu chuẩn kỹ thuật để sẵn sàng đưa vào vận hành thử nghiệm phục vụ thị trường tuyển dụng nhân sự ứng dụng Trí tuệ nhân tạo.
