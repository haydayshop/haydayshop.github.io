# Barn Silo Food Hay Day Shop

Web bán hàng tĩnh chạy trên GitHub Pages: https://haydayshop.github.io/

## Kho hàng và giá (tự động từ Google Sheet)

Nguồn dữ liệu chính là Google Sheet **Kho hàng Hay Day Shop**, tab `Kho`
(web đọc bản CSV công khai, tự làm mới mỗi 60 giây):

- Cột A: mã món (ví dụ `p01` = Chén kem, `p11` = Đường nâu, `m01` = Thẻ màu).
- Cột B: số set còn lại (công thức tự tính từ cột G).
- Cột E: giá bán 1 set (đồng). Sửa giá ở đây là web khách tự đổi theo;
  để trống hoặc ghi sai định dạng thì web giữ giá dự phòng trong code.
  Giá `0` là hợp lệ (ví dụ Thức ăn bò).
- Cột G: số món lẻ trong game — đây là cột chủ shop nhập tay.
  Gói: Thẻ màu 1.000 món/set, Bó hoa kim cương 50 món/set, còn lại 100 món/set.
  Để trống cột G thì web hiện "Kho: liên hệ shop" và không giới hạn số lượng;
  điền `0` là hết hàng, web khóa nút thêm vào giỏ.
- Dịch vụ farm không áp dụng kho.

`inventory.json` chỉ còn là dữ liệu dự phòng khi không tải được Sheet.

## Tool nội bộ tính giá / set hàng / tồn kho

Trang `tool.html` (https://haydayshop.github.io/tool.html) là trang nội bộ
của chủ shop: không có link từ trang khách và có meta `noindex`.
Tool tự lấy giá + tồn kho từ Sheet, quy món lẻ ra set, lập phiếu tính gửi
khách, và có nút **Đã giao — trừ kho**.

## Trừ kho tự động bằng Apps Script

Nút "Đã giao — trừ kho" gọi một Google Apps Script Web App gắn với Sheet kho
(code ở `apps-script/Code.gs`). Script kiểm tra mật khẩu quản trị
(Script Properties: `ADMIN_PASSWORD`), kiểm tra đủ hàng cho toàn bộ phiếu
rồi mới trừ cột G, chống trừ trùng bằng mã phiếu và ghi tab "Lịch sử giao".

Triển khai một lần trong tài khoản Google của chủ shop: mở Sheet >
Tiện ích mở rộng > Apps Script > dán `apps-script/Code.gs` > đặt
`ADMIN_PASSWORD` trong Project Settings > Script Properties >
Deploy > Web app (Execute as: Me, Who has access: Anyone) >
copy URL dán vào mục "Cài đặt kết nối trừ kho" trong `tool.html`.
Hướng dẫn chi tiết nằm ở comment đầu file `apps-script/Code.gs`.
Mật khẩu và URL Apps Script không ghi vào repo này.

## Kiểm tra và đóng gói

CircleCI chạy `scripts/validate_inventory.py` (kiểm tra danh sách món khớp
giữa `index.html`, `inventory.json`, `tool.html` và có `apps-script/Code.gs`)
rồi đóng gói bản web thành artifact `haydayshop-web.tar.gz`.
Repo web chính: `haydayshop/haydayshop.github.io`;
repo chạy CircleCI: `dtmasstel3-ops/hay-day-shop-` (push đồng bộ cả hai).
