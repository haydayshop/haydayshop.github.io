# Barn Silo Food Hay Day Shop

Web ban hang tinh chay tren GitHub Pages: https://haydayshop.github.io/

## Kho hang

So luong ton kho nam trong `inventory.json`:

- Moi mon co mot ma (vi du `p01` = Chen kem, `p11` = Duong nau).
- Gia tri la so set con lai, so nguyen tu 0 tro len. `0` = het hang, web tu khoa nut them vao gio.
- `null` = chua cap nhat, web hien "Kho: lien he shop" va khong gioi han so luong chon.
- Dich vu farm khong ap dung kho.

Sua so trong `inventory.json`, cap nhat `updatedAt`, roi push len GitHub.
GitHub Pages tu cap nhat web; CircleCI kiem tra file kho co khop danh sach mon khong
(`scripts/validate_inventory.py`) va dong goi ban web thanh artifact.

Luu y: web dat hang qua Zalo, chua co may chu nen kho khong tu tru khi khach gui don.
Chu shop xac nhan don xong thi sua lai so set trong `inventory.json`.
