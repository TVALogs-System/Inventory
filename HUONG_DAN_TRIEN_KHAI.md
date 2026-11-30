# Triển khai TVA | Quản lý kho — GitHub · Cloudflare Pages · Google Sheet · Google Drive

Kiến trúc:
- **Giao diện** (`web/`): chạy trên **Cloudflare Pages**, mã nguồn lưu trên **GitHub**.
- **Máy chủ** (`gas/Code.gs`): **Google Apps Script** (Web App) — đọc/ghi **Google Sheet** (dữ liệu) và **Google Drive** (phiếu, XNT, billing, sao lưu).
- Không cần Supabase.

## Bước 1 · Đưa mã nguồn lên GitHub
1. Giải nén `tva-kho.zip`. Trên GitHub tạo repo **Private** (vd `tva-kho`) → *uploading an existing file* → kéo cả thư mục (`web/`, `gas/`, `seed/`…) → Commit.
2. Hoặc dùng git: `git init && git add . && git commit -m "TVA kho" && git remote add origin <url> && git push -u origin main`.

## Bước 2 · Google Sheet và thư mục Drive
Đã điền sẵn trong `gas/Code.gs` (`SHEET_IDS` B1–B5 + `ARCHIVE`, `ROOT_FOLDER_ID`) theo các ID bạn đang dùng — bỏ qua bước này. Chỉ cần chắc chắn tài khoản Google chạy Apps Script có quyền sửa các Sheet và thư mục đó.

## Bước 3 · Cài đặt Apps Script (máy chủ)
1. Mở https://script.google.com → **Dự án mới** → đặt tên `TVA System`.
2. Xóa nội dung `Code.gs` mặc định, dán toàn bộ nội dung file **`gas/Code.gs`** trong repo.
3. Sửa `CONFIG` ở đầu file:
   - `SHEET_IDS`, `ROOT_FOLDER_ID`: đã điền sẵn.
   - `INIT_ADMIN`: `user` (vd `admin`) và `pass` (từ 6 ký tự) = **tài khoản admin đầu tiên**.
4. Chọn hàm **`setup`** ở thanh trên → **Chạy** → cấp quyền (Sheets + Drive; nếu hiện “Ứng dụng chưa được xác minh” → *Nâng cao* → *Tiếp tục*). Xem *Nhật ký thực thi* báo “Setup xong”.
5. **XÓA mật khẩu** khỏi `CONFIG.INIT_ADMIN.pass` rồi lưu lại (mật khẩu đã được băm và lưu trong Sheet).
6. **Triển khai → Triển khai mới → Ứng dụng web**: *Thực thi bằng*: **Tôi**; *Người có quyền truy cập*: **Bất kỳ ai** → Triển khai → copy **URL** dạng `https://script.google.com/macros/s/…/exec`.
   Mọi thao tác dữ liệu đều cần đăng nhập (token ký HMAC), nên Web App “Bất kỳ ai” vẫn an toàn.
7. Mỗi lần **sửa Code.gs** sau này: *Triển khai → Quản lý bản triển khai → ✏️ → Phiên bản: Phiên bản mới → Triển khai* (URL giữ nguyên).

## Bước 4 · Trỏ giao diện về Apps Script
Mở `web/index.html`, tìm dòng `const CLOUD_URL = '…'` (gần đầu file) và thay bằng URL `/exec` ở Bước 3. Commit lên GitHub.

## Bước 5 · Đưa giao diện lên Cloudflare Pages (miễn phí, hỗ trợ repo riêng tư)
1. https://dash.cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git** → chọn repo.
2. *Framework preset*: None · *Build command*: để trống · *Build output directory*: `web` → **Save and Deploy**.
3. Link của bạn: `https://<tên-dự-án>.pages.dev` (Cloudflare hiển thị đầu trang dự án). Mỗi lần push GitHub, Cloudflare tự cập nhật.

## Bước 6 · Đăng nhập lần đầu và kiểm tra
1. Mở link Cloudflare → đăng nhập bằng tài khoản admin ở Bước 3.
2. Lần đầu, hệ thống thấy Sheet còn trống nên **tự nạp dữ liệu đầu SKX + CitiPower** (lệnh đến 30/09/2026 vào kho lưu trữ, phần còn lại vào dữ liệu đang dùng). Chờ thanh tiến trình chạy xong (vài chục giây – 1–2 phút).
3. Kiểm tra: SKX **611 mã**, tồn **129.856,804**; CitiPower **54 mã**, tồn **6.442** (tổng 136.298,804); Billing hiện đủ khoản.
4. Mở Google Sheet `TVA Dữ liệu` sẽ thấy các tab: `TaiKhoan`, `KhachHang`, `SanPham`, `LenhNhap`, `ChiTietNhap`, `LenhXuat`, `ChiTietXuat`…

## Cài thành ứng dụng trên màn hình điện thoại (PWA)
Hệ thống đã có sẵn cấu hình PWA (`web/manifest.webmanifest`, `web/sw.js`, thư mục `web/icons/`). **Đưa nguyên cả thư mục `web/` lên nơi host** (không chỉ `index.html`) và mở bằng địa chỉ **https**.
- **Android (Chrome)**: mở đường link → menu ⋮ → **Cài đặt ứng dụng** (hoặc **Thêm vào màn hình chính**).
- **iPhone (Safari)**: mở đường link → nút **Chia sẻ** → **Thêm vào Màn hình chính**.
- Ứng dụng mở toàn màn hình, có biểu tượng **TVA Kho**. Mở nhanh hơn; mất mạng vẫn mở được khung ứng dụng nhưng **dữ liệu luôn lấy từ máy chủ** (không lưu dữ liệu trong máy).
- Khi có bản `index.html` mới: tải lại trang (hoặc đóng mở app 2 lần) là nhận bản mới. Muốn ép mọi máy nạp lại, đổi `VERSION` ở đầu `web/sw.js`.
- Không hiện nút cài đặt? Kiểm tra đang dùng **https**, và `manifest.webmanifest`, `icons/` đã được tải lên cùng `index.html`.

## Cont khác · CBM cả cont · Bậc giá riêng theo lệnh nhập
**Trên lệnh nhập (Nhập kho)** có thêm:
- Loại cont **Cont khác** (cùng với Cont thường / làm sạch / bao / xe tải) kèm *Số cont*.
- Cột **CBM cả cont**: nhập tổng CBM của cả cont khi hàng không có quy cách CBM từng mã. **Không bắt buộc**, để trống với cont làm sạch, cont bao hoặc cont khác nếu không có.
- Cột **Bậc giá riêng**: bấm *Bậc giá…* để đặt tối đa 4 bậc (số tấn × đơn giá/tấn) và đơn giá cho phần còn lại. Ví dụ lệnh 50 tấn: bậc 1 = 5 tấn × giá A, bậc 2 = 8 tấn × giá B, còn lại 37 tấn × giá C. Để trống tất cả để về giá thường.

**Dùng trong billing** (Thiết lập billing → chọn *Nguồn số liệu* của dòng phí):
| Nguồn | Ý nghĩa |
|---|---|
| `Nhập — CBM cả cont` | tổng CBM cả cont của các lệnh nhập trong kỳ (mọi loại cont) |
| `Nhập cont làm sạch / bao / thường / khác — CBM cả cont` | như trên, tách theo loại cont |
| `Nhập cont khác — số cont / tấn / pallet / CBM / số lượng` | đại lượng riêng của cont khác (không tính chung vào "Nhập kho thường") |
| `Nhập — phí theo BẬC GIÁ RIÊNG của từng lệnh` | tự cộng tiền theo bậc của các lệnh có đặt bậc giá; số lượng = tổng tấn các lệnh đó, đơn giá hiển thị = giá bình quân |

Lệnh nhập đã đặt bậc giá **không bị tính lại** vào các đại lượng nhập thường (`Nhập kho thường — tấn…`), tránh tính trùng. Với khách tính billing theo nhóm hàng, bậc giá áp theo phần của lệnh thuộc nhóm đó.

**Cơ sở dữ liệu**: các trường mới (`contType`, `contNo`, `contCbm`, `tier`) lưu ngay trong lệnh nhập (cột `_json` của tab `LenhNhap`); bảng tổng `GiaoDich_TatCa` có thêm các cột *Loại cont/xe, Số cont, CBM cả cont, Tiền bậc giá*.

## Vận hành
- **Bảng tổng + tách theo khách**: Thiết lập mục khác → *Lưu trữ đám mây* → **Sao lưu vào Google Sheet**. Ghi tab **`GiaoDich_TatCa`** (mọi lệnh nhập, xuất, giao dịch của mọi khách trong **1 bảng** để lọc/tra cứu, gồm cả kho lưu trữ), và mỗi khách 3 tab `SKX_NHAP`, `SKX_XUAT`, `SKX_TON`, `CTP_NHAP`… (Cột *CBM cả cont*, *Tiền bậc giá* chỉ ghi ở dòng đầu của lệnh nên cộng cột không bị nhân đôi.)
- **Sao lưu dữ liệu lên Drive**: nút *Sao lưu dữ liệu lên Drive* → file JSON trong `TVA System/Sao lưu` (giữ 40 bản mới nhất). Phiếu/XNT/Billing nằm trong `Phiếu`, `XNT`, `Billing`; file thư mục `Lệnh` tự xóa sau 15 ngày.
- **Thêm khách mới có sẵn dữ liệu**: Thiết lập mục khác → *Nhập gói dữ liệu khách hàng (.json)* (mẫu `seed/goi_du_lieu_CitiPower.json`).
- **Làm lại từ đầu (xóa sạch dữ liệu)**: Apps Script → *Cài đặt dự án* → *Thuộc tính tập lệnh* → thêm `ALLOW_RESET` = `YES` → chọn hàm **`resetAllData`** → Chạy. Xóa dữ liệu nghiệp vụ (khách, mã hàng, vị trí, lệnh, tồn, kho lưu trữ, chấm công, billing…), giữ tài khoản. Sau đó trên mọi trình duyệt/điện thoại: tải lại trang (hoặc xóa dữ liệu trang) rồi đăng nhập.
- **Quên mật khẩu admin**: điền mật khẩu mới vào `CONFIG.INIT_ADMIN.pass` → chạy hàm `resetAdminPassword` → xóa mật khẩu khỏi CONFIG.

## Lưu ý
- **Chưa thử trên Google thật** (môi trường soạn thảo không ra được mạng ngoài). Logic đã kiểm thử bằng giả lập Apps Script + trình duyệt tự động; lần đầu nên chạy thử và báo lại lỗi nếu có.
- Apps Script chậm hơn cơ sở dữ liệu thật: mỗi lượt gọi 1–3 giây. Hệ thống đã gộp tải đầu vào 1 lượt (`boot`), chỉ tải phần dữ liệu đã đổi, và khi lưu chỉ ghi các dòng thay đổi. Lần tải đầu tiên trên máy mới sẽ lâu nhất (khoảng 5–10 giây); các lần sau nhanh hơn.
- Giới hạn Google: 1 ô Sheet tối đa 50.000 ký tự (hệ thống tự chia nhỏ); 6 phút mỗi lượt chạy; tối đa 10 triệu ô mỗi file Sheet — khi dữ liệu lớn dần nên dùng file riêng cho `ARCHIVE`.
- Chỉ **một người ghi tại một thời điểm** theo cơ chế khóa; nếu hai người sửa cùng một mục, người lưu sau được báo xung đột và chọn cách xử lý.
- Bảo mật: giữ repo **Private**; không để mật khẩu trong `CONFIG` sau khi chạy `setup`.
- Mã hàng SKX có phân biệt chữ hoa/thường không nhất quán trong file gốc (vd `Hsi`/`HSI`). Hệ thống coi là một mã, nên tồn kho cộng đúng.
