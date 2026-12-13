<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).

### Xác minh trước khi ký hợp đồng

Chạy migration Prisma trên staging trước khi mở các trang xác minh. Backend cần cấu hình Supabase Storage hiện có với quyền sử dụng bucket riêng tư `contract-verification-private` và bucket scan hợp đồng. Bucket giấy tờ chỉ dùng qua backend. Dùng hồ sơ mẫu để kiểm tra quyền đọc tài liệu và quy trình duyệt.

Sau khi kiểm tra luồng nộp và duyệt trên staging, đặt `CONTRACT_VERIFICATION_REQUIRED=true` ở backend để bật kiểm tra khi xin OTP, ký điện tử và gửi tệp scan. Mọi bản scan mới cần lưu trong bucket hợp đồng riêng tư và được admin đối chiếu trong trang **Duyệt xác minh** trước khi ghi nhận đã ký. Cờ xác minh kiểm soát yêu cầu hồ sơ bổ sung, còn bước duyệt scan luôn áp dụng. Route upload bằng URL cũ yêu cầu chuyển sang tải tệp trực tiếp. Hợp đồng đã ký trước đó vẫn sử dụng hồ sơ ký hiện có.

Triển khai migration `20261116190000_add_contract_public_lookup_code` trước phiên bản API mới. Triển khai frontend cùng API vì các thao tác lưu, gửi và phản hồi hợp đồng yêu cầu `expectedVersion`. OTP cũ chưa gắn điều khoản cần được cấp lại. Liên kết tra cứu theo số hợp đồng cũ vẫn hiển thị trạng thái ký với dữ liệu giới hạn.

### Ký số VNPT SmartCA (MVP)

SmartCA mặc định tắt. Luồng OTP email và tải bản scan vẫn dùng các API hiện có.
Chạy migration Prisma trước khi deploy code có enum SmartCA. Chỉ bật trên demo sau khi cấu hình:

- `SMARTCA_ENABLED=true` và `SMARTCA_ENVIRONMENT=demo`.
- `SMARTCA_CLIENT_ID`, `SMARTCA_CLIENT_SECRET` và `SMARTCA_REDIRECT_URI`. Callback OAuth đăng ký với VNPT là `/api/contracts/smartca/oauth/callback` trên backend.
- `SMARTCA_TOKEN_KEY` là khóa ngẫu nhiên lưu ngoài repo, mã hóa hex gồm 64 ký tự. Phiên cấp quyền lưu access token đã mã hóa và yêu cầu kết nối lại khi hết hạn.
- `SMARTCA_NOTIFY_URL` trỏ tới `/api/contracts/smartca/notify` nếu cấu hình nhận thông báo. Backend xác nhận lại bằng `gettraninfo`.
- `SMARTCA_PYTHON` trỏ tới Python đã cài `scripts/requirements-smartca.txt`. `SMARTCA_TRUST_ROOTS` trỏ tới PEM trust bundle được xác nhận với VNPT. Chạy backend từ thư mục `backend`.
- Nếu VNPT báo ký thành công nhưng PDF bị từ chối, lượt ký chuyển sang `NEEDS_RECONCILIATION` và lịch sử hợp đồng lưu lý do cùng mã giao dịch. Admin có thể kiểm tra lại giao dịch trong mục Đối soát lượt ký. Sau khi xác nhận với VNPT rằng có thể ký lại, admin nhập kết quả xác nhận và đóng lượt ký có PDF lỗi để người ký mở lượt mới.
- Cấu hình Supabase Storage riêng tư cho bucket `contract-smartca-private`. Backend lưu PDF gốc và mỗi PDF đã ký, đồng thời chỉ cấp link đọc ngắn hạn cho người có quyền.

Không có tài khoản VNPT demo: chạy máy chủ giả lập trong `smartca-mock/` và đặt `SMARTCA_MOCK_URL` (xem `smartca-mock/README.md`). Biến này bị bỏ qua khi `SMARTCA_ENVIRONMENT=production`.

MVP yêu cầu HR tải PDF trước khi gửi duyệt. Admin đối chiếu và duyệt dấu vân tay SHA-256 của từng chứng thư theo tài khoản đã xác minh. Doanh nghiệp ký trước, ứng viên ký tiếp trên bản PDF kết quả.

Luồng hiện chỉ chấp nhận kết quả PDF Base64 từ `documents[0].dataSigned` và PDF được ghi nối tiếp. Trước khi bật production, xác nhận trường kết quả và verify hai chữ ký với chứng thư demo thực tế. Lỗi gửi yêu cầu không rõ kết quả giữ trạng thái cần đối soát. Backend không tự gửi trùng. Callback chứa giao dịch đã được VNPT xác nhận có thể nối lại lượt ký đó.

### Đồng bộ tuyển dụng sau khi ký hợp đồng

Áp dụng migration `20261116200000_contract_signed_delivery` trước khi chạy backend mới. Cấu hình RabbitMQ để gửi sự kiện `contracts.signed.v1`. Backend lưu sự kiện khi hoàn tất ký và gửi lại các sự kiện chưa publish mỗi 5 giây. Recruitment ghi kết quả xử lý trong `recruitment_contract_inbox`. Theo dõi outbox chưa publish, các bản ghi `APPLICATION_MISSING` hoặc `STAGE_CONFLICT` và queue `recruitment_contract_signed_dead` để đối soát.

Với `STAGE_CONFLICT`, xác nhận hợp đồng vẫn ở trạng thái `SIGNED` và đối chiếu lý do hồ sơ đã đổi giai đoạn. Nếu nghiệp vụ xác nhận hồ sơ cần được ghi nhận trúng tuyển, khôi phục điều kiện `OFFERED` với offer `ACCEPTED` qua quy trình xử lý dữ liệu nội bộ, rồi phát lại payload gốc từ outbox với cùng `eventId`. Consumer chỉ nhận xử lý lại bản ghi xung đột khớp hợp đồng và hồ sơ. Sau khi thành `APPLIED`, các bản giao trùng sẽ được bỏ qua.

Áp dụng thêm migration `20261116210000_offer_accepted_delivery` khi triển khai luồng tạo nháp mới. Recruitment phát `recruitment.offer.accepted.v1` qua outbox và Contracts lưu dấu nhận theo mã sự kiện. Kiểm tra điều kiện tạo nháp gọi trực tiếp ranh giới Recruitment, nên vẫn hoạt động khi sự kiện chưa tới.

Áp dụng migration `20261116220000_add_contract_revisions` trước backend mới. Bản gửi mới lưu điều khoản và thông tin hiển thị các bên; hợp đồng gửi trước migration tiếp tục dùng dữ liệu hiện có khi không có bản lưu.

Áp dụng migration `20261116230000_contract_admin_listing` trước khi triển khai danh sách admin. Tạm dừng tạo và gửi hợp đồng hoặc tạo yêu cầu bảo hành giữa lúc chạy migration và chuyển backend sang bản mới để các hồ sơ phát sinh có đủ dữ liệu tìm kiếm. Migration ưu tiên thông tin các bên từ bản hợp đồng đã lưu và dùng dữ liệu hồ sơ hiện tại để bổ sung thông tin tìm kiếm cho hợp đồng cũ. Migration không tạo hoặc sửa bản hợp đồng đã ký.
