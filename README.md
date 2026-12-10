# Phước Swiss · Bộ nguồn triển khai Vercel

Sổ tay tiếng Việt nằm trong [docs/Huong-dan-Phuoc-Swiss.pdf](docs/Huong-dan-Phuoc-Swiss.pdf). Trang 3–7 dành cho kỹ thuật, trang 8 hướng dẫn tạo quản trị viên đầu tiên, trang 9 hướng dẫn thêm nhân viên và duyệt cấu hình thuế.

## Hai thành phần cần triển khai

| Thành phần | Cách chạy |
| --- | --- |
| Website | Import kho Git này vào Vercel với Node 24.x, preset Other và Root Directory có vercel.json. Giữ mặc định Output Directory. Lệnh npm run build:vercel sinh .vercel/output theo Build Output API v3. |
| Backend, SQLite, ảnh và chứng từ | Dùng cùng mã nguồn và Node 24 trên một dịch vụ chạy liên tục, có HTTPS và ổ bền vững. Tệp render.yaml dựng một Render Web Service cùng persistent disk trả phí. Cũng có thể dùng VPS có ổ dữ liệu riêng. |

Backend mới chạy ứng dụng ở gốc hostname, BASE_PATH để trống. Hai hostname của backend và Vercel phải khác nhau. Gói này không chứa tệp SQLite hay ảnh khách đã tải lên bản VPS review.

### Trên backend

1. Với Render, chọn New → Blueprint, kết nối kho, kiểm tra dịch vụ và ổ đĩa trước khi tạo. Với VPS, chạy `npm ci --include=dev`, `npm run build`, rồi chạy `npm start` dưới trình quản lý dịch vụ.
2. Đặt APP_MODE=production, PHUOCSWISS_DATA_DIR là đường dẫn tuyệt đối trên ổ bền vững. Blueprint dùng /var/data/phuocswiss. Dùng một instance.
3. Chọn PHUOCSWISS_ADMIN_EMAIL và PHUOCSWISS_BOOTSTRAP_PASSWORD (14–128 ký tự, không khoảng trắng ở hai đầu) khi khởi động trên ổ mới. Sau đăng nhập thành công, gỡ biến mật khẩu rồi khởi động lại với cùng ổ. Biến bootstrap chỉ có hiệu lực trước lần tạo owner đầu tiên.
4. Đặt PUBLIC_ORIGIN bằng URL HTTPS công khai cuối cùng của Vercel, không có đường dẫn hay dấu / cuối. TRUST_PROXY=1 khi truy cập qua HTTPS reverse proxy tin cậy. Render dùng HOST=0.0.0.0 và PORT do nền tảng cấp. Để preview riêng tư, đặt PREVIEW_PASSWORD trên backend và private trên Vercel.
5. Thư mặc định tắt. Khi cần, cấu hình NOTIFICATION_TO, NOTIFICATION_FROM, SMTP_URL (bí mật phía backend) và NOTIFICATIONS_ENABLED=1. VPS có relay nội bộ cũng có thể dùng 127.0.0.1:25.

### Trên Vercel

1. Đưa nội dung ZIP sau khi giải nén lên kho Git riêng. Chọn Add New → Project → import kho.
2. PSWISS_BACKEND_ORIGIN nhận URL HTTPS của backend gốc (ví dụ https://backend.example.com). PSWISS_SITE_ACCESS nhận `public` hoặc `private`; mặc định là `public`.
3. `public` phục vụ frontend từ Vercel và chỉ proxy API, ảnh upload, catalog động và điểm đăng nhập preview. Để trang vào thẳng không hỏi mật khẩu, giữ PSWISS_SITE_ACCESS là `public` hoặc xóa biến này, đồng thời xóa PREVIEW_PASSWORD trên backend và khởi động lại. `private` chuyển mọi đường dẫn đến cổng preview của backend và cần PREVIEW_PASSWORD.
4. Deploy rồi truy cập Production Domain. Nếu Vercel cấp hostname khác dự kiến, sửa PUBLIC_ORIGIN trên backend trước khi đăng nhập. Khi đổi biến trên Vercel phải redeploy.
5. Mở /admin ở đúng hostname Vercel và đăng nhập bằng email/mật khẩu đã chọn. /private dành cho khách hàng. Demo cũ và bản mới dùng hai bộ dữ liệu riêng.

### Kiểm thử và sao lưu

- `npm test` chạy bộ kiểm thử nghiệp vụ với dữ liệu tạm. Chạy trong môi trường phát triển với APP_MODE và các biến bootstrap production chưa đặt.
- `npm run build` chuẩn bị dist cho backend. `npm run build:vercel` cần PSWISS_BACKEND_ORIGIN và tạo gói định tuyến cùng frontend cho Vercel.
- `npm run backup` chạy trong môi trường backend đang gắn đúng ổ và tạo bản sao SQLite, files/ và manifest. Sổ tay mô tả trình tự khôi phục.
- Trong production, thao tác ghi của The Exchange còn giới hạn ở demo. Thanh toán ngân hàng và phát hành hóa đơn điện tử chưa có kết nối trực tiếp. Bản cài mới khởi tạo 16 thiết kế với giá chờ nhập.

Tham khảo [Vercel Build Output API](https://vercel.com/docs/build-output-api) · [Vercel Rewrites](https://vercel.com/docs/routing/rewrites) · [Render Persistent Disks](https://render.com/docs/disks).
