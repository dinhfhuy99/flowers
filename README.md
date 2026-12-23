# Bó hoa Point Cloud — Next.js + three.js

> Tiêu đề tab trình duyệt: **❤️❤️** (đổi ở `app/layout.tsx`, mục `metadata.title`).

Bó hoa 3D dựng **hoàn toàn bằng hạt sáng** (point cloud), chạy trên trình duyệt bằng WebGL, deploy được lên Vercel.
Bố cục, loài hoa và màu sắc dựng lại theo ảnh bó hoa mẫu. Hiệu ứng (hạt bay từ con bướm tụ lại thành bó hoa)
lấy cảm hứng từ video TikTok tham khảo. Nút **"🎁 Ú òa"** (chữ nhảy tung tăng) hiện một que cắm ảnh nhân vật
bằng hạt, có viền sáng, cắm giữa các bông hoa. Bấm **"Bó hoa"** để quay lại.

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # kiểm tra bản production (Vercel chạy đúng lệnh này)
```

---

## 1. Video gốc được làm thế nào (phân tích từng khung hình)

| Quan sát trong video | Ý nghĩa kỹ thuật |
|---|---|
| Cửa sổ `hoa.py`, hàm `on_draw`, terminal Python | Python + **pyglet** (OpenGL), vẽ bằng `GL_POINTS` |
| Dòng code `...hader(fragment,'fragment')` | Tự viết **GLSL shader** |
| `np.random.default_rng(27).standard_normal(...)` | Vị trí xuất phát của hạt = nhiễu Gauss có seed cố định |
| `anchor='mm'` … `.tobytes(), pitch=4096).get_texture()` | Dùng PIL vẽ chữ thành texture (atlas 1024 px RGBA) |
| Phóng to thấy chữ `rose`, `lily`, `paper` | **Mỗi điểm là một ký tự**: hoa hồng ghép từ chữ "rose"... |
| Bướm bay vào, hạt toả theo bướm, bó hoa hiện từ dưới lên | Mỗi hạt có **thời điểm cất cánh** theo độ cao, bay từ vị trí con bướm về chỗ của nó |

Lý do bó hoa trong video "trông thật" là nhờ ba yếu tố:
1. Hình học đúng, mỗi loài hoa là một **mặt cong toán học**.
2. **Chiếu sáng từng điểm** theo pháp tuyến.
3. **Mật độ rất cao**, hàng trăm nghìn tới hàng triệu điểm.

Dự án này dùng lại đúng ba nguyên lý đó. Theo yêu cầu, mỗi điểm là **hạt tròn phát sáng** thay vì chữ.

---

## 2. Cấu trúc mã nguồn

```
app/                      trang Next.js (App Router), trang tĩnh
components/
  ClientViewer.tsx        tải BouquetViewer chỉ ở trình duyệt (ssr: false)
  BouquetViewer.tsx       giao diện: canvas + nút "Xem ảnh"
lib/bouquet/
  math.ts random.ts color.ts   vector, hệ trục cục bộ (Frame), RNG có seed, màu
  sampler.ts              ★ rải hạt lên mặt cong theo độ dài cung
  cloud.ts                gom hạt vào typed array (đẩy thẳng lên GPU)
  timeline.ts             dòng thời gian lắp ráp + quỹ đạo bướm (JS & GLSL giống hệt)
  palette.ts              bảng màu đo từ ảnh mẫu
  shapes/*.ts             từng loài hoa, lá, giấy, voan, nơ, con bướm
  composition.ts          ★ bố cục bó hoa, "đăng ký" theo ảnh mẫu
  portrait.ts             que cắm ảnh: viền sáng bằng distance transform
  shaders.ts              GLSL: lắp ráp, chiếu sáng, hạt phát sáng
  scene.ts                three.js: renderer, bloom, camera, bướm, bụi sáng
public/portrait.png       ảnh nhân vật đã tách nền (thay được)
```

---

## 3. Nguyên lý: từ hàm toán học tới hạt sáng

Mỗi bộ phận được mô tả bằng một hàm **P(u, v) → điểm 3D**. `sampler.ts` rải hạt theo các bước:

1. Chia mặt cong thành **các hàng** (u = hằng số), khoảng cách giữa các hàng đo bằng độ dài thật trên mặt.
2. Trên mỗi hàng, đi dọc theo v với bước rất nhỏ, cộng dồn độ dài cung. Cứ đủ `spacing` thì đặt một hạt.
   Nhờ vậy hạt **cách đều nhau** dù mặt cong bị kéo giãn ở đâu.
3. Pháp tuyến **n = ∂P/∂u × ∂P/∂v** tính bằng sai phân hữu hạn, dùng cho chiếu sáng.
4. Chỗ các hàng dồn sát nhau (ví dụ tâm bông hồng), bỏ bớt hạt ngẫu nhiên để mật độ luôn đều.
5. Xê dịch nhẹ từng hạt trong mặt phẳng tiếp tuyến để hạt không xếp thành lưới cứng.

Mỗi hạt có các thuộc tính: vị trí, pháp tuyến, màu (đã nhân sẵn bóng tối khe cánh), kích thước,
thời điểm cất cánh, độ toả, số ngẫu nhiên, loại vật liệu. Toàn bộ bó hoa là **một** `THREE.Points` duy nhất.

## 4. Từng loài hoa

**Hoa hồng** (`shapes/rose.ts`) là một mặt xoắn ốc:
```
x ∈ [0,1] từ gốc ra mép cánh;  t: góc xoắn (t nhỏ = cánh ngoài, t lớn = cánh trong)
p(t) = (π/2)·e^(−t/8π)                  độ mở: cánh ngoài xoè ~100°, cánh trong dựng đứng → búp giữa
u(t) = 1 − (1 − mod(k·t, 2π)/π)⁴ / 2      k ≈ 3.6 cánh mỗi vòng, giữa cánh dài, mép cánh ngắn
y(x) = 2(x² − x)²·sin p + c·x⁶            lòng thìa của cánh + mép cánh ngoài cuộn ngược
r = u(x sin p + y cos p),  h = u(x cos p − y sin p),   P = (r cos t, h, r sin t)
```
Khe giữa hai cánh và các vòng cánh trong được tô tối hơn (ambient occlusion nướng sẵn), nên mắt đọc được từng cánh.

**Cẩm chướng** cũng xoắn ốc nhưng ~8 cánh/vòng. Mép cánh có **răng cưa** (sin tần số cao) và cánh **gợn sóng** (frill).

**Cúc pingpong** (bông tím lớn) là một quả cầu gồm ~300 cánh nhỏ xếp theo **xoắn ốc Fibonacci** (góc vàng 137,5°), giống quy luật của hoa thật.
Mỗi hạt tìm cánh gần nhất: gần tâm cánh thì đẩy ra và tô sáng, ở khe thì tối.

**Nụ cát tường**: thân giọt nước, có rãnh xoắn `cos(5φ + 10s)`.

**Bông dài tím**: các vòng nụ nhỏ quanh cuống Bézier.

**Bạch đàn**: các cặp lá mọc đối, cặp sau xoay 90°.

**Lá**: gân giữa cong đều, có dạng đóng `cy = sin(as)/a, cz = (cos(as) − 1)/a`.

**Giấy gói kiểu Hàn**: mỗi tờ có "sống" là đường Bézier từ cổ bó hoa phình ra ôm vòm hoa rồi dựng lên.
Mặt giấy **xoay về phía người xem** như cánh hoa khổng lồ, gập chữ V dọc giữa, mép trên cắt xéo nên có góc nhọn.

**Voan**: chỉ rải hạt trên **sợi lưới** (hai họ đường u = const, v = const). Giữa các ô để trống nên nhìn xuyên được, viền voan sáng hơn.

**Nơ lụa**: vòng nơ là "ống dẹt" (elip từ nút ra rồi quay về), dải đuôi xoắn nhẹ, cuối cắt khía chữ V, có viền hồng đậm và chữ in trắng.

## 5. Bám sát ảnh mẫu: "đăng ký" bằng tia camera

`composition.ts` coi ảnh mẫu (423×472 px) như được chụp từ `CAMERA_HOME` (phía trước, cao hơn bó hoa, chúc xuống ~11°).
Với mỗi thứ đo được trên ảnh, ta **bắn một tia từ camera qua đúng pixel đó**:
- **Bông hoa**: giao với mặt vòm hoa (elipsoit), cho ra vị trí 3D và hướng nhìn của bông.
  Kích thước thật bằng bán kính (pixel) × khoảng cách ÷ tiêu cự.
- **Tờ giấy**: giao với mặt trụ bán kính ρ quanh bó hoa, cho ra đỉnh tờ giấy.
- **Nút nơ, đuôi nơ**: giao với mặt phẳng z = hằng số.

Nhìn từ góc mặc định, từng bông nằm đúng chỗ như ảnh. Phía sau và hai bên (ảnh không thấy) được lấp thêm hoa,
sau đó rải **thêm hoa ngẫu nhiên** vào mọi khe hở (~50 bông). Màu được đo trực tiếp trên ảnh, lấy trung bình vùng
5–9 px quanh từng bông. Logo chữ trên ảnh mẫu không được dựng lại.

## 6. Shader: lắp ráp, chiếu sáng, hạt phát sáng

- **Lắp ráp**: hạt cất cánh lúc `delay = 0.45 + T·4.6 s`, trong đó T là thứ tự dựng.
  Thứ tự là ống giấy → voan → nơ → vương miện giấy → lá → hoa (mỗi bông nở từ tâm ra) → cành.
  Điểm xuất phát là `flightPath(delay)`, tức vị trí con bướm đúng lúc đó. Quỹ đạo bướm viết **giống hệt**
  ở JS và GLSL (`timeline.ts`). Hạt bay theo Bézier bậc 2, đang bay thì có màu bụi hồng trắng.
- **Chiếu sáng từng hạt**:
  - khuếch tán kiểu "wrap" (cánh hoa mỏng cho ánh sáng xuyên qua);
  - ánh sáng trời/đất (hemisphere);
  - viền sáng ở góc xiên (fresnel);
  - bóng lụa cho ruy băng;
  - mặt trong giấy tối hơn một chút.
- **Hạt tròn phát sáng**: mỗi hạt là đốm tròn, lõi sáng hơn viền. Bộ đệm có MSAA 4× và `alphaToCoverage`
  nên mép mịn mà không cần sắp xếp độ sâu. Hậu kỳ **bloom** nhẹ (chỉ vùng thật sáng mới toả quầng).
  Tone mapping **Neutral** giữ đúng sắc hồng. Khoảng 3,5% số hạt thỉnh thoảng loé sáng (lấp lánh).
- Bài học thực tế: **không ẩn hạt bằng `gl_PointSize = 0`**, vì nhiều GPU ép tối thiểu 1 px.
  Hạt chưa tới lượt được đẩy ra ngoài vùng nhìn (clip space).

## 7. Que cắm ảnh (nút "Ú òa")

1. `public/portrait.png` là ảnh nhân vật **đã tách nền** (làm sẵn bằng GrabCut).
2. `portrait.ts` tạo mặt nạ dáng người, rồi chạy **distance transform** (2 lượt quét).
   Vùng cách dáng người 0 < d ≤ R pixel chính là **viền sáng**, tự bo theo dáng người và dày đều.
3. Mỗi hạt của ảnh có "nguồn" là một hạt ngẫu nhiên trên các bông hoa. Bấm nút thì hạt bay từ hoa lên ghép thành ảnh:
   khuôn mặt trước, viền và que sau. Bấm lần nữa thì bay ngược về.
4. Tấm ảnh **gắn cố định vào bó hoa**, cắm từ ngọn xuống giữa các bông, nên xoay bó hoa thì ảnh xoay theo.
   Nhìn từ phía sau sẽ thấy mặt lưng trắng.

**Đổi ảnh khác**: ghi đè `public/portrait.png` bằng một ảnh PNG **nền trong suốt** (tách nền bằng remove.bg, Canva...).
Nếu ảnh còn nền, chương trình tự cắt khung oval và vẫn thêm viền sáng.
Vị trí và kích thước que chỉnh ở `PICK_CENTER`, `PICK_HEIGHT` trong `lib/bouquet/scene.ts`.

> Lưu ý: khi deploy công khai, ai có link cũng xem (và tải) được ảnh này.

## 7b. Nhạc nền

- Mở trang là **thử phát nhạc ngay**. Trình duyệt cho phép thì nhạc và bó hoa chạy luôn.
- Nếu trình duyệt chặn tự phát tiếng (thường gặp trên điện thoại khi người xem chưa chạm vào trang lần nào),
  trang hiện màn **"🎁 Mở quà đi hihi 😊"**. Chạm một cái thì nhạc và hiệu ứng bó hoa **bắt đầu cùng lúc**.
- Nhạc tăng âm dần và tự tạm dừng khi người xem chuyển sang tab khác.
- **Dùng bài của bạn** (ví dụ "Bling Bling Christmas"): chép file vào **`public/music.mp3`**, trang tự phát.
  Bạn cần có quyền dùng bài đó công khai (bài tự mua bản quyền, hoặc nhạc miễn phí bản quyền).
  Repo GitHub đang để công khai, nên đẩy file nhạc lên đó cũng là chia sẻ công khai.
- **Phát từ một đoạn** (ví dụ đoạn "the lights on the strings go blink"): đặt số giây vào `MUSIC_FROM_SECONDS`
  trong `lib/music.ts`. Trang bắt đầu phát tại giây đó, hết bài thì quay lại đúng đoạn đó.
  Muốn dò thời điểm mà chưa sửa code thì thêm `?from=45` vào URL (45 = số giây).
- Chưa có file thì trang tự chơi **"Jingle Bells"** dạng hộp nhạc, có chuông xe trượt tuyết và bass "bùm-chát".
  Âm thanh tổng hợp hoàn toàn bằng Web Audio (`lib/music.ts`), không cần file. Giai điệu (1857) đã thuộc phạm vi công cộng.

## 8. Hiệu năng (đo thật, Full HD 1920×1080, RTX 3050)

| Mức | Số hạt (kể cả ảnh) | Thời gian dựng | GPU / khung | FPS tối đa |
|---|---|---|---|---|
| Thấp (`?q=low`) | ~422 nghìn | ~0,4 s | 5,4 ms | ~186 |
| Vừa (điện thoại tự chọn) | ~826 nghìn | ~0,7–0,9 s | 6,7 ms | ~149 |
| Cao (máy tính tự chọn) | ~1,4 triệu | ~1,2–1,5 s | 7,0 ms | ~144 |

**Bộ nhớ (đã tối ưu, đo thật)**:

| Màn hình | RAM JavaScript | Bộ đệm render GPU | Dữ liệu hạt GPU |
|---|---|---|---|
| Máy tính Full HD | ~20 MB | ~47 MB | ~27 MB |
| Màn 4K | ~20 MB | ~60 MB | ~27 MB |
| Điện thoại (×3) | ~19 MB | ~34 MB | ~16 MB |

Cách tối ưu:
- Mỗi hạt nén còn **20 byte** (tọa độ Int16, các thuộc tính khác 8/16 bit).
- **Xóa bản sao trong RAM** ngay khi dữ liệu đã lên GPU.
- Bộ đệm render có **trần ~5 megapixel**; MSAA ×2 chỉ bật ở màn mật độ điểm ảnh thấp.
- Lúc dựng bó hoa, cấp phát đúng cỡ ngay từ đầu, không nhân đôi rồi sao chép.
- Nếu trình duyệt làm mất ngữ cảnh WebGL, trang tự dựng lại bó hoa.

**Ưu tiên độ nét**: luôn render đúng độ phân giải gốc của màn hình (devicePixelRatio, tối đa ×3).
Điện thoại dùng mức Vừa vì màn nhỏ đã đủ dày hạt, và mức Cao tốn khoảng 120 MB bộ nhớ, dễ khiến
trình duyệt điện thoại đóng tab. **Lưới an toàn**: chỉ khi máy quá yếu (dưới 20 FPS kéo dài ~3 giây sau
khi dựng xong) mới tự hạ độ phân giải ×0,8 mỗi bậc, không thấp hơn ×1,25. Các con số trên đo bằng GPU
máy tính. Điện thoại thật chưa được đo, cần thử trên máy của người xem.

## 9. Deploy lên Vercel

- **Cách 1**: đẩy thư mục lên GitHub → vercel.com → *Add New Project* → chọn repo. Vercel tự nhận Next.js,
  không cần cấu hình hay biến môi trường.
- **Cách 2**: `npx vercel` (lần đầu đăng nhập), rồi `npx vercel --prod`.

Trang là **static** nên tải rất nhanh. Toàn bộ tính toán chạy trên trình duyệt của người xem.

## 10. Tham số URL (để kiểm thử)

| Tham số | Tác dụng |
|---|---|
| `?q=low\|medium\|high` | ép mức chất lượng |
| `?bg=studio` | nền xám giống ảnh mẫu, để so sánh |
| `?t=8&freeze` | nhảy tới giây 8 và dừng thời gian, khung hình trùng góc chụp ảnh mẫu |
| `?photo=1` | tự hiện que ảnh khi bó hoa lắp xong |
| `?rotate=1` | bật tự xoay |
| `?hud=1` | hiện GPU / số hạt / FPS |
| `?debug` | log số hạt từng bộ phận, `window.bouquet` để điều khiển từ console |

## 11. Tương tác

Kéo để xoay · cuộn chuột hoặc chụm hai ngón để phóng to · **nhấp đúp** để xem lại hiệu ứng lắp ráp ·
nút **🎁 Ú òa / Bó hoa** hiện sau khi bó hoa lắp xong. Hộp quà lắc lư và chữ nhảy để gây chú ý;
nếu người dùng bật "giảm chuyển động" trong hệ điều hành thì nút đứng yên.

Thu nhỏ bị giới hạn ở 1,2 lần khung mặc định để bó hoa luôn đủ lớn; phóng to gần thì không giới hạn
(tối đa tới 0,9 đơn vị, đủ để nhìn rõ từng hạt).
