# furnicore-status — kênh dự phòng thông báo sự cố (feature 007, research R6)

Nguồn của repo GitHub **công khai** `furnicore-status`. GitHub Pages phục vụ `status.json`; app FurniCore đọc tệp này khi
máy chủ bản quyền không trả lời (và dùng nó làm phép thử "có Internet" — constitution 2.0.2 I).

## Dựng một lần (người bán)

1. Tạo repo công khai `furnicore-status` trên GitHub, chép toàn bộ thư mục này vào gốc repo; chuyển
   `workflows/status.yml` vào `.github/workflows/status.yml`.
2. Settings → Pages: Source = "Deploy from a branch", nhánh `main`, thư mục `/ (root)`. Địa chỉ:
   `https://<github-user>.github.io/furnicore-status/status.json` (ghi vào `src-tauri/resources/license_keys.json`).
3. Settings → Secrets and variables → Actions: thêm secret `STATUS_SIGNING_KEY` = khóa bí mật **trạng thái** (do
   `npm --prefix license-server run keys:new` in ra — KHÁC khóa bản quyền). Không bao giờ ghi khóa vào repo.
4. Thêm biến `HEALTH_URL` = `https://license.<tên-miền>/v1/health`.

## Định dạng

Phong bì `{ "p": base64url(JSON), "s": base64url(chữ ký Ed25519 trên "FC-STATUS-v1" ‖ p) }`, `p` =
`{ "v":1, "incident": bool, "message": str, "issued_at": ms, "valid_until": ms }` (contracts/server-api.md §7).
`status.json` trong thư mục này chỉ là MẪU chưa ký — workflow ghi đè bằng bản có chữ ký; `state.json` (workflow tự tạo)
đếm số lần health lỗi liên tiếp. Test: `npm --prefix license-server run test:status`.
