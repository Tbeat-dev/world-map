# Vigil Square Map Editor & Procedural Map Package

Gói mã nguồn và tài nguyên đầy đủ cho **công cụ dựng map (Map Editor)**, **bản đồ Vigil Square**, và **toàn bộ logic sương mù (GPU fluid mist + procedural fog fallback)** trích xuất từ `Eteru-ThreeJS-VFX 2026.12.17`, đóng gói gọn trong một thư mục `map/` độc lập.

## Chạy ngay không cần cài thêm thư viện

1. Giải nén `vigil-square-map.zip` để được thư mục `map/`.
2. Mở terminal trong thư mục `map/` và chạy:
   ```bash
   node server.mjs
   ```
3. Mở trình duyệt tại `http://localhost:3000` (tự mở thẳng tab **Map Editor**; muốn xem chế độ **Explore** thì chuyển tab hoặc bấm phím **E**).

## Dùng với Agent / tích hợp vào game

1. Copy thư mục `map/` vào dự án game của bạn.
2. Bảo agent đọc file `map/AGENT_INSTALL.md` để tự động tích hợp logic map, sương mù, va chạm, minimap và renderer 3D.
3. Chạy kiểm tra unit test thuần logic (Node.js 20+):
   ```bash
   node --test tests/map.test.mjs
   ```

## Nội dung chính

- **Map Editor trực quan** (`map.html`, `styles/map.css`, `src/map/mapApp.js`): xóa sạch map mặc định (**Blank Map**), đặt **Crypt / Gate / Graves / Shrine / Pine / Broadleaf / Bush** kèm khung xem trước 3D, xoay (**Q**), xóa, 5 bảng màu lá chuẩn khớp shader, lưới snap, hoàn tác (**Ctrl+Z**), xuất/nhập JSON `custom-map-v1`.
- **100% logic bản đồ procedural** (`src/map/mapLogic.js`, `mapConfig.js`, `mapWorld.js`, `minimap.js`): mặt lát đá, cỏ clipmap 4 vòng, cây/bụi procedural (prewarm đủ 14 hình ngay khung 1), bia mộ/cổng/hầm mộ/đền thờ, hố thiên thạch, radar minimap 45°.
- **Đầy đủ logic sương mù (Mist & Fog)**: mô phỏng sương mù GPU (`src/survival/fluidMist.js`, `mistArcs`, `mistEddies`, `mistHistory`, `mistLighting`, `mistShaders`, `mistSources`, `mistTerrain`, `src/combat/mistShaders.js`, `src/engine/mistComposite.js`, `mistVolume.js`), shader sương mù procedural fallback tự động cho thiết bị không hỗ trợ float buffer, và `THREE.Fog` đổi màu theo hoàng hôn (`dusk`).
- **Đã kèm sẵn**: `three@0.187.0`, `OrbitControls.js`, font `Bree Serif` / `Nunito`, bản vá standalone cho `src/engine/film.js`, unit tests (`tests/map.test.mjs`) và `server.mjs`.
