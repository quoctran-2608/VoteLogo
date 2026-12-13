# PROJECT_SPEC — Bình chọn thiết kế (Design Review & Voting)

## 1. Mục tiêu sản phẩm

Ứng dụng web phục vụ việc **xem, bình chọn và góp ý thiết kế logo** cho hai dự án:
- **Băng hà đến Giác ngộ**
- **Đạo Phật này lạ lắm**

### Triết lý sản phẩm: SIMPLE — SMART — EFFICIENT
- **SIMPLE (Đơn giản trong trải nghiệm):** Thành viên chọn tên hoặc tự thêm tên mới, tự động vào đúng vòng bình chọn đang mở của từng dự án, xem logo rõ ràng với thao tác chạm lớn, dễ hiểu cả với người lớn tuổi.
- **SMART (Thông minh trong xử lý):** Chuẩn hóa tên, gắn `memberId` và mã phương án (`A, B, C...`) cố định; đảm bảo mỗi dự án chỉ mở duy nhất một vòng bình chọn bằng **Firestore Atomic Transaction + Security Rules (`getAfter`)**; ký upload Cloudinary trên server runtime; bộ xử lý 4 chế độ bình chọn thống nhất tự động kiểm tra giới hạn, chống xếp hạng trùng, tự xóa ưu tiên khi bỏ chọn và lưu bản nháp theo `memberId` + `roundId`.
- **EFFICIENT (Hiệu quả trong quản trị):** Khu vực Admin bảo vệ bằng Google Auth + danh sách UID cấp quyền trước (`/admins/{uid}`), quản lý trọn vẹn dự án, thành viên, vòng bình chọn và các phương án logo nhiều ảnh theo thời gian thực.

---

## 2. Công nghệ & Hạ tầng

| Thành phần | Công nghệ / Cấu hình | Trạng thái |
| :--- | :--- | :--- |
| Frontend & UI | React, TypeScript, Tailwind CSS, Lucide Icons | Hoàn thành (Chặng 01) |
| Kiểu chữ | Be Vietnam Pro (Google Fonts) | Hoàn thành (Chặng 01) |
| Firebase Project ID | `project-972e9392-39d9-4314-bb5` | Đã kết nối (Chặng 02) |
| Firestore Database ID | `ai-studio-9c051c22-2739-4823-9754-bf1bfcafee45` | Đã kết nối (Chặng 02) |
| Firebase Authentication | Anonymous Auth (thành viên chạy ngầm) + Google Sign-In (Admin) | Đã tích hợp (Chặng 02) |
| Cloud Firestore & Rules | Client SDK + `firestore.rules` default-deny + Master Gate + Atomic `getAfter()` + ballot/status pairing + server-time deadline + response lock + `publishedResults` tách biệt theo 3 chế độ công bố | Đã cập nhật & deploy (Chặng 08) |
| Quản lý Dự án, Thành viên & Vòng bình chọn | Lưu trữ dự án, sắp xếp/ẩn thành viên, CRUD vòng bình chọn nguyên tử + giới hạn chọn nhiều (`maxSelections`) + khóa cấu hình khi đã có phản hồi | Hoàn thành (Chặng 03–06) |
| Cloudinary Free (Signed Upload) & Phương án logo | Server runtime `/server.ts` ký upload xác minh Admin UID + quản lý phương án A/B/C nhiều ảnh + nhân bản tái sử dụng URL (không sao chép phiếu/kết quả/phê duyệt) | Hoàn thành (Chặng 04 & 08) |
| Gallery & Trải nghiệm bình chọn 4 phương thức | Gallery thống nhất 4 chế độ, xem ảnh toàn màn hình, "Chưa có phương án phù hợp", thanh thao tác cố định, lưu bản nháp theo `memberId` + `roundId` | Hoàn thành (Chặng 05) |
| Góp ý & Gửi phiếu chính thức vào Firestore | Góp ý từng logo (kể cả logo không chọn) + góp ý chung, 4 trạng thái tham gia, 1 ballot duy nhất/thành viên/vòng, ghi đè ẩn nội dung phiên khác, khóa sửa vòng khi đã có phản hồi | Hoàn thành (Chặng 06) |
| Thống kê kết quả & Phân tích (Admin) | Phân tích dữ liệu thực tế từ Firestore theo 4 phương thức, biểu đồ thanh ngang kèm thumbnail, ma trận thành viên × phương án, danh sách góp ý theo logo/thành viên/chung | Hoàn thành (Chặng 07) |
| Công bố kết quả, Phê duyệt thiết kế & Xuất dữ liệu | 3 chế độ công bố (`private`/`summary`/`detailed`) tách riêng `publishedResults` + cảnh báo công bố chi tiết, ghi nhận phê duyệt thủ công, xuất CSV UTF-8 BOM chống formula injection & JSON kèm cảnh báo URL ảnh | Hoàn thành (Chặng 08) |
| Ràng buộc chi phí & AI | Tương thích AI Studio Starter Tier, không billing/Blaze/Firebase Storage, không Base64, không Gemini API | Tuân thủ xuyên suốt |

---

## 3. Nguyên tắc thiết kế (Design System)

### Phong cách: Minimal Editorial Gallery & Radical Simplicity (UX Cleanup)
- Tối giản triệt để trải nghiệm người dùng (**Radical Simplicity**): người dùng chỉ cần **chọn tên → chọn dự án → xem logo → bình chọn và góp ý**.
- **Không phơi bày nội dung kỹ thuật hay giải thích thừa:** Loại bỏ slogan, tiêu đề phụ, tiếng Anh trang trí, mô tả cách hệ thống vận hành (Firebase, bản nháp cục bộ, phiên truy cập, trọng số) và các thẻ chỉ chứa văn bản giải thích.
- **Điều hướng tinh gọn theo ngữ cảnh:** Bỏ thanh điều hướng 4 mục (desktop & mobile) và bỏ footer lặp lại; header chỉ còn nút quay lại theo ngữ cảnh cùng tên thành viên để đổi tên, đảm bảo chỉ duy nhất một thanh thao tác cố định ở đáy màn hình bình chọn trên mobile (không chồng lấn). Không hiển thị nút Quản trị nổi bật trong luồng bình chọn (giữ nguyên đường truy cập Admin `#/admin` và liên kết kín đáo ngoài luồng bỏ phiếu).
- **Chọn tên chủ động & Dự án tối giản:** Màn hình chọn tên chỉ gồm tiêu đề *"Chọn tên của mình"*, danh sách tên (không tự động chọn thành viên đầu tiên), lựa chọn *"Tên khác"* và nút *"Tiếp tục"*. Trang dự án chỉ hiển thị tên dự án, ảnh bìa thật nếu có (bỏ ảnh minh họa giả), số phương án chính xác, trạng thái tham gia cá nhân và nút hành động ngắn gọn (1–5 từ).
- **Trình bày công bằng & Cảnh báo cốt lõi:** Tất cả thẻ phương án dùng chung khung ảnh (`aspect-[4/3]`, `object-contain`, không cắt xén/bóp méo), giữ thứ tự cố định của Admin; giữ lại ngắn gọn các cảnh báo quan trọng về quyền riêng tư, ghi đè phiếu, hết hạn và lỗi gửi dữ liệu.
- **Tối ưu di động & người lớn tuổi:** Chữ rõ (`15px–16px`), tương phản cao, nút lựa chọn lớn (`min-h-[48px]`), luôn kèm chữ và biểu tượng (không chỉ dựa vào màu sắc).

### Bảng màu chuẩn — Thiền Vị (Trà Ngọc, Trầm Hương & Giấy Dó)
- **Nền nhẹ thiền vị (Atmospheric Zen Backdrop):** Hình nền phong cách thủy mặc tối giản kết hợp nền giấy Dó sáng ấm, sương mờ non xanh, mặt hồ phẳng lặng và nhành trúc mảnh ở góc trên (`zen_mist_backdrop`), phủ lớp sương sáng rất nhẹ phía sau để tạo cảm giác thanh tịnh mà vẫn giữ độ đọc rõ ràng.
- **Background (Canvas fallback):** `#F7F5EE`
- **Surface (Thẻ & thanh điều hướng):** Kính giấy Dó mờ `rgba(255, 253, 249, 0.86–0.92)` (`backdrop-blur-md`, viền đá ấm `#E2DDD0`, bóng đổ nhẹ); riêng khung hiển thị từng logo luôn giữ nền trắng trung tính `#FFFFFF` để đánh giá đúng màu sắc thiết kế.
- **Primary text (Mực tàu ấm):** `#232924`
- **Secondary text (Rêu đá trầm):** `#5F665D`
- **Primary Accent (Ngọc Trà Thiền):** `#2E6B55` (hover: `#225341`, soft tint: `#EAF3EE`)
- **Secondary Accent (Hoàng Trầm — Ưu tiên nhất / Cảnh báo nhẹ):** `#B87D2A` (ink: `#6E460E`, soft: `#FBF3E4`, border: `#E8CFA1`)
- **Semantic Success (Lá Sen — Đã gửi phiếu / Phê duyệt):** `#1F6E50` (soft: `#EAF5EF`, border: `#B3DBC7`)
- **Semantic Danger (Chu Sa — Hết hạn / Lỗi):** `#A63429` (soft: `#FDF2F1`, border: `#F0C6C2`)
- **Border:** `#E2DDD0` (hover: `#C8C0AE`)

---

## 4. Kiến trúc dữ liệu & Bảo mật (Cập nhật Chặng 08)

### A. Server Runtime — Cloudinary Signed Upload (`/server.ts`)
- Chạy trên Express cổng `3000` (gắn `vite.middlewares` ở dev, phục vụ `dist/` ở production).
- 3 biến bí mật server-only: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
- `POST /api/cloudinary/sign` xác minh RS256 Firebase ID Token + quyền Admin trong `/admins/{uid}`, cưỡng chế `PNG/JPG/WebP`, `≤ 5 MB/ảnh`, `≤ 20 ảnh/phương án`, `overwrite=false` và `public_id` duy nhất.

### B. Các collection trên Cloud Firestore
1. **`/members/{memberId}`** — Thành viên với `memberId` cố định, `sortOrder`, `active` (`allow delete: if false`).
2. **`/projects/{projectId}`** — Dự án hỗ trợ lưu trữ (`archived`), con trỏ nguyên tử `openRoundId` (`allow delete: if false`).
3. **`/projects/{projectId}/rounds/{roundId}`** — Vòng bình chọn với 4 trạng thái (`draft`, `open`, `closed`, `cancelled`), 4 phương thức bình chọn, `maxSelections` (`1..50` hoặc `null`), thời hạn tùy chọn (`deadlineAt`), `validOptionCount`, `activeOptionIds`, `hasResponses` (khóa một chiều `false -> true` khi có phiếu đầu tiên), `firstBallotMemberId`, `clonedFromRoundId`, `publishMode` (`private` | `summary` | `detailed`, mặc định `private`, chỉ khác `private` khi `status == 'closed'`), `publishedAt`, và `approval` (quyết định phê duyệt thủ công).
4. **`/projects/{projectId}/rounds/{roundId}/options/{optionId}`** — Phương án logo mã cố định `A, B, C...`, tối đa 20 ảnh Cloudinary (`secureUrl`, `publicId`, `version`, metadata), đồng bộ nguyên tử `validOptionCount` & `activeOptionIds` (`allow delete: if false`). Khi vòng đã có phản hồi (`hasResponses == true`), chỉ cho phép chỉnh sửa nhỏ `conceptName` và `description`.
5. **`/projects/{projectId}/rounds/{roundId}/ballots/{memberId}`** — Phiếu bình chọn & góp ý riêng tư gốc, 1 thành viên — 1 vòng — 1 ballot duy nhất (`ballotId = "${roundId}__${memberId}"`, `weight: 1`). Chỉ phiên đã gửi (`ownerUid == request.auth.uid`) hoặc Admin được đọc (`get`); thành viên không bao giờ đọc `ballots` khi xem kết quả công bố.
6. **`/projects/{projectId}/rounds/{roundId}/participationStatus/{memberId}`** — Trạng thái tham gia tách biệt hoàn toàn khỏi nội dung phiếu, ghi đồng bộ nguyên tử cùng `ballots/{memberId}`.
7. **`/projects/{projectId}/rounds/{roundId}/publishedResults/{docId}`** — Bản công bố kết quả tách biệt hoàn toàn khỏi `ballots`, chia 2 tài liệu độc lập:
   - `summary`: chỉ chứa tổng quan tham gia, số phiếu, tỷ lệ, điểm, thứ hạng từng logo và `approval` — **tuyệt đối không chứa** tên thành viên hay góp ý riêng. Thành viên chỉ được đọc khi vòng `closed` và `publishMode in ['summary', 'detailed']`.
   - `detailed`: chứa ma trận lựa chọn, tên thành viên và góp ý (đã loại bỏ `ownerUid`). Thành viên chỉ được đọc khi vòng `closed` và `publishMode == 'detailed'`; bị xóa nguyên tử ngay khi chuyển về `summary` hoặc `private`.
8. **`/admins/{adminUid}`** & **`/appConfig/bootstrap_v1`** — Phân quyền Admin cấp trước & khởi tạo một lần.

### C. Trải nghiệm Gallery & Lưu Bản nháp Thành viên (Chặng 05)
- **Bộ xử lý trạng thái (`/src/utils/votingDraft.ts`):**
  1. **Chọn một (`single_choice`):** Tối đa 1 phương án; chọn phương án khác tự thay thế lựa chọn cũ.
  2. **Chọn nhiều (`multiple_choice`):** Không giới hạn hoặc áp dụng đúng giới hạn `maxSelections` do Admin thiết lập trên vòng; hiển thị thông báo rõ khi chạm giới hạn.
  3. **Top 3 (`top_3_ranking`):** Xếp hạng tối đa 3 phương án với điểm `3 — 2 — 1`, không bắt buộc đủ 3; tự động chặn xếp hạng trùng logo (gán cùng logo sang hạng khác sẽ tự chuyển sạch khỏi hạng cũ).
  4. **Chọn nhiều và ưu tiên (`multiple_with_favorite`):** Chọn nhiều (tôn trọng `maxSelections` nếu có) và đánh dấu tối đa 1 phương án **Ưu tiên nhất**; khi bỏ chọn phương án đang được ưu tiên, hệ thống **tự động xóa trạng thái ưu tiên**.
- **Lựa chọn "Chưa có phương án phù hợp":** Luôn hiển thị cuối gallery; khi chọn sẽ tự động xóa mọi lựa chọn/xếp hạng/ưu tiên logo khác (nhưng vẫn giữ nguyên góp ý của thành viên).
- **Lưu bản nháp cục bộ:** Tự động lưu theo khóa `drv_voting_draft_v1:{memberId}:{roundId}` trong `localStorage`, đồng bộ an toàn khi danh sách phương án hoặc cấu hình vòng thay đổi (`reconcileDraftWithRound`).

### D. Góp ý, Gửi phiếu thực tế & Bảo vệ toàn vẹn (Chặng 06)
- **Góp ý linh hoạt:** Hỗ trợ góp ý riêng từng phương án logo (thu gọn/mở ngay trên thẻ, tối đa 1.000 ký tự, cho phép góp ý cả phương án không chọn) và góp ý chung cho vòng (tối đa 2.000 ký tự). Cho phép gửi `Chỉ góp ý` mà chưa chọn logo nào.
- **4 trạng thái tham gia rõ ràng:** `Chưa tham gia` (`not_participated`), `Chỉ góp ý` (`comment_only`), `Chưa có phương án phù hợp` (`none_suitable`), và `Đã bình chọn` (`voted`).
- **Quyền riêng tư theo phiên & Ghi đè phiếu an toàn:** Không yêu cầu PIN/mật khẩu; phiên đã gửi phiếu (`sessionOwnerUid == user.uid`) đọc lại được đúng nội dung mình đã gửi; phiên/thiết bị khác chỉ thấy trạng thái từ `participationStatus` (không tự động đọc `ballots/{memberId}` cũ) và có thể gửi phiếu thay thế trực tiếp sau khi thấy cảnh báo ghi đè rõ ràng.
- **Toàn vẹn dữ liệu & Khóa vòng sau phản hồi:** Firestore Rules xác thực trên server trạng thái `round.status == 'open'`, thời hạn `request.time <= round.deadlineAt`, thành viên đang hoạt động, `activeOptionIds` hợp lệ, giới hạn lựa chọn theo chế độ và cặp ghi nguyên tử `ballots` + `participationStatus` + khóa một chiều `round.hasResponses = true`. Khi mạng lỗi/mất kết nối, bản nháp cục bộ luôn được giữ nguyên và chỉ báo thành công sau khi Firestore xác nhận `batch.commit()`.

### E. Thống kê kết quả & Phân tích dành cho Admin (Chặng 07)
- **Tính toán theo yêu cầu (On-demand):** Truy vấn một lần (`getDocs`) đối với `rounds`, `options`, `ballots` và `members` khi Admin mở trang kết quả, chuyển vòng hoặc bấm `Tải lại số liệu` — không mở listener cập nhật liên tục tốn quota.
- **Công thức thống kê chuẩn xác (`/src/utils/resultsAnalytics.ts`):**
  - **6 chỉ số tổng quan:** Người tham gia, Đã chọn logo, Chỉ góp ý, Chưa có phương án phù hợp, Chưa tham gia (chỉ tính thành viên đang hiển thị chưa gửi phiếu; thành viên đã ẩn nhưng có phiếu lịch sử vẫn được giữ nguyên), và Tổng số góp ý (góp ý theo logo + góp ý chung).
  - **Mẫu số tỷ lệ ủng hộ:** `Số người đã chọn logo + Số người chọn chưa có phương án phù hợp` (loại trừ người chỉ góp ý và người chưa tham gia).
  - **Chọn một & Chọn nhiều:** Số lượt chọn và tỷ lệ % trên mẫu số (ở chế độ chọn nhiều, tổng tỷ lệ các phương án có thể vượt 100%).
  - **Xếp hạng Top 3:** Tổng điểm trọng số `3 — 2 — 1` kèm phân tách số lượt `Hạng 1`, `Hạng 2`, `Hạng 3` và số lượt vào Top 3.
  - **Chọn nhiều & Ưu tiên:** Hai chỉ số hoàn toàn độc lập là `Lượt ủng hộ` và `Lượt ưu tiên nhất`, có thanh biểu đồ và thứ hạng đồng hạng riêng biệt.
  - **Xử lý đồng hạng:** Xếp hạng chuẩn cạnh tranh (`1, 1, 3...`), hiển thị rõ `Đồng hạng X` khi các phương án bằng điểm/bằng phiếu; tuyệt đối không tự động phê duyệt phương án nhiều phiếu nhất.
- **Giao diện & Quyền riêng tư:** Biểu đồ thanh ngang kèm thumbnail logo (bấm để xem phóng lớn toàn bộ ảnh biến thể), ma trận thành viên × phương án phân biệt rõ `Chưa tham gia` với `Chưa có phương án phù hợp` và `Chỉ góp ý`, danh sách góp ý 3 góc nhìn (`Theo logo`, `Theo thành viên`, `Góp ý chung`).

### F. Công bố kết quả, Phê duyệt thiết kế & Xuất dữ liệu (Chặng 08)
- **Ba chế độ công bố (`private`, `summary`, `detailed`):** Mặc định luôn là `private` (chỉ Admin xem). Chỉ cho phép công bố sau khi vòng đã đóng (`round.status == 'closed'`), cưỡng chế đồng thời ở giao diện, dịch vụ và `firestore.rules`. Chế độ `detailed` bắt buộc hộp thoại cảnh báo xác nhận trước khi công khai danh tính và góp ý. Khi mở lại hoặc hủy vòng, hệ thống tự động đưa `publishMode` về `private` và xóa sạch bản công bố cũ.
- **Tách dữ liệu thực sự ở tầng Database:** Thành viên chỉ đọc từ `publishedResults/summary` (chế độ Tổng hợp) hoặc `publishedResults/summary` + `publishedResults/detailed` (chế độ Chi tiết), tuyệt đối không truyền dữ liệu riêng tư xuống client rồi mới ẩn bằng UI.
- **Phê duyệt thiết kế thủ công:** Kết quả bình chọn chỉ mang tính tham khảo; hệ thống không bao giờ tự động chọn logo nhiều phiếu nhất. Admin ghi nhận trạng thái (`Chưa quyết định`, `Đã phê duyệt thiết kế`, `Yêu cầu chỉnh sửa`), phương án chọn thủ công theo thứ tự A→Z, phiên bản, người phê duyệt, ngày và lý do.
- **Xuất dữ liệu an toàn theo vòng (`/src/utils/exportRoundData.ts`):** Hỗ trợ CSV UTF-8 BOM (`\uFEFF`) chống formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`, kể cả sau khoảng trắng đầu) và JSON chứa metadata + URL ảnh Cloudinary kèm thông báo rõ URL không phải bản sao lưu file ảnh gốc.
- **Cô lập khi nhân bản vòng:** `duplicateRoundAsDraftByAdmin` chỉ giữ cấu hình thiết kế và URL ảnh Cloudinary hiện có; luôn đặt `status: 'draft'`, `hasResponses: false`, `publishMode: 'private'`, `publishedAt: null`, `approval: null` và không sao chép phiếu, trạng thái tham gia hay kết quả công bố.

---

## 5. Lộ trình & Tiến độ triển khai

### Chặng 01 — Khung giao diện, Design System & Điều hướng (Hoàn thành)
- [x] Thiết lập Design System Minimal Editorial Gallery & font Be Vietnam Pro.
- [x] Xây dựng bộ component dùng chung và 8 màn hình Thành viên / Admin.

### Chặng 02 — Tích hợp Firebase (Hoàn thành)
- [x] Cấp phát Firebase Project (`project-972e9392-39d9-4314-bb5`) và Database (`ai-studio-9c051c22-2739-4823-9754-bf1bfcafee45`).
- [x] Triển khai Anonymous Auth ngầm, 9 thành viên mặc định, 2 dự án, và Google Admin Auth kiểm tra `/admins/{uid}`.

### Chặng 03 — Quản lý Dự án, Thành viên & Vòng bình chọn (Hoàn thành)
- [x] CRUD + lưu trữ dự án, sắp xếp/ẩn thành viên (`memberId` bất biến), quản lý nhiều vòng bình chọn mỗi dự án với 4 trạng thái & 4 phương thức, đảm bảo 1 vòng mở/dự án bằng Transaction + `firestore.rules`.

### Chặng 04 — Cloudinary Free (Signed Upload) & Quản lý phương án logo (Hoàn thành)
- [x] Server Signed Upload (`/server.ts`), quản lý phương án `A, B, C...` nhiều ảnh (kéo thả, tiến độ, thử lại, chọn đại diện, chú thích, sắp xếp), cưỡng chế 5 MB & 20 ảnh đa tầng, hoàn thiện nhân bản vòng tái sử dụng URL ảnh gốc.

### Chặng 05 — Gallery & Bình chọn dành cho Thành viên (Hoàn thành)
- [x] Sử dụng dữ liệu phương án logo thật từ Firestore và hình ảnh thật từ Cloudinary theo đúng thứ tự cố định của Admin.
- [x] Thẻ thiết kế công bằng (`LogoOptionCard`), trình xem ảnh toàn màn hình (`FullScreenImageViewer`), 4 phương thức bình chọn thống nhất + `maxSelections`, lựa chọn "Chưa có phương án phù hợp", thanh thao tác cố định và lưu bản nháp cục bộ theo `memberId` + `roundId`.

### Chặng 06 — Góp ý & Lưu phiếu bình chọn thực tế vào Firestore (Hoàn thành)
- [x] Góp ý riêng từng phương án logo (kể cả phương án không chọn) và góp ý chung cho vòng bình chọn; hỗ trợ gửi `Chỉ góp ý` khi chưa chọn logo.
- [x] Phân biệt đầy đủ 4 trạng thái: `Chưa tham gia`, `Chỉ góp ý`, `Chưa có phương án phù hợp`, `Đã bình chọn`; mọi thành viên có trọng số ngang nhau (`weight = 1`).
- [x] Cơ chế 1 Thành viên — 1 Vòng — 1 Ballot duy nhất (`ballots/{memberId}`), tách riêng `participationStatus/{memberId}`, đọc lại phiếu theo phiên gửi (`ownerUid == request.auth.uid`) và ghi đè mù kèm cảnh báo từ phiên khác không cần đọc phiếu cũ.
- [x] Ghi nguyên tử (`writeBatch`) kết hợp Firestore Security Rules kiểm tra trạng thái vòng mở, thời hạn server (`request.time <= deadlineAt`), phương án hợp lệ (`activeOptionIds`), giới hạn lựa chọn, giữ nguyên bản nháp khi lỗi mạng và chỉ báo thành công khi Firestore xác nhận.
- [x] Khóa thay đổi cấu hình phương thức/phương án (cả UI lẫn Security Rules) ngay khi vòng đã có phản hồi (`hasResponses == true`), chỉ cho chỉnh sửa nhỏ tên concept/mô tả; thay đổi cấu trúc phải nhân bản sang vòng mới.

### Chặng 07 — Trang kết quả & phân tích dành cho Admin (Hoàn thành)
- [x] Tải và tính toán dữ liệu bình chọn thực tế từ Firestore khi Admin mở trang kết quả hoặc bấm tải lại (không giả lập số liệu, không listener liên tục).
- [x] Hiển thị đủ 6 chỉ số: số người tham gia, đã chọn logo, chỉ góp ý, chưa có phương án phù hợp, chưa tham gia, và tổng số góp ý.
- [x] Cài đặt và kiểm thử tự động bộ công thức thống kê cho cả 4 phương thức (chọn một, chọn nhiều có tổng tỷ lệ > 100%, Top 3 tính điểm 3–2–1 và phân rã hạng 1/2/3, chọn nhiều & ưu tiên với hai chỉ số độc lập, mẫu số loại trừ người chỉ góp ý, hiển thị đồng hạng).
- [x] Biểu đồ thanh ngang kèm thumbnail logo (hỗ trợ xem phóng lớn), ma trận thành viên × phương án phân biệt rõ người chưa tham gia với người không chọn logo, và danh sách góp ý theo logo / theo thành viên / góp ý chung.
- [x] Giữ toàn bộ kết quả riêng tư cho Quản trị viên và không tự động phê duyệt phương án nhiều phiếu nhất.

### Chặng 08 — Công bố kết quả, Phê duyệt thiết kế & Xuất dữ liệu (Hoàn thành)
- [x] Triển khai 3 chế độ công bố (`Riêng tư`, `Tổng hợp`, `Chi tiết`), mặc định riêng tư, chỉ cho công bố sau khi đóng vòng và có hộp thoại cảnh báo trước khi công bố chi tiết.
- [x] Tách `publishedResults` (`summary` và `detailed`) độc lập khỏi `ballots` gốc kèm Security Rules kiểm tra nghiêm ngặt theo chế độ công bố (đã lint và deploy lên Firestore).
- [x] Trang Kết quả dành cho Thành viên hỗ trợ đầy đủ 3 chế độ công bố và chỉ tải đúng dữ liệu được phép xem.
- [x] Biểu mẫu & biểu ngữ ghi nhận quyết định phê duyệt thiết kế từ người có thẩm quyền (logo, phiên bản, người phê duyệt, ngày, lý do, hoặc chưa quyết định / yêu cầu chỉnh sửa) — không tự động chọn phương án nhiều phiếu nhất.
- [x] Xuất dữ liệu theo từng vòng định dạng CSV UTF-8 BOM (chống formula injection) và JSON (kèm metadata, URL ảnh tham khảo và thông báo rõ không phải bản sao lưu file ảnh).
- [x] Kiểm tra và xác nhận nhân bản vòng giữ nguyên nội dung thiết kế & ảnh Cloudinary nhưng không sao chép phiếu, trạng thái tham gia, kết quả công bố hay quyết định phê duyệt.

### Chặng UX Cleanup — Radical Simplicity (Hoàn thành)
- [x] Loại bỏ slogan, tiếng Anh trang trí, mô tả dư thừa, giải thích cơ chế kỹ thuật (Firebase, bản nháp, phiên, trọng số) và các thẻ chỉ chứa văn bản giải thích trên toàn bộ luồng thành viên.
- [x] Tinh gọn màn hình Chọn tên (`NameSelectionPage`): chỉ gồm tiêu đề *"Chọn tên của mình"*, danh sách tên, lựa chọn *"Tên khác"* nội tuyến và nút *"Tiếp tục"*; bỏ tự động chọn thành viên đầu tiên ở lần truy cập đầu.
- [x] Tinh gọn trang Dự án (`ProjectsPage`): chỉ hiển thị tên dự án, ảnh bìa thật nếu có (loại bỏ ảnh minh họa giả), số phương án chính xác, trạng thái cá nhân theo thời gian thực (`participationStatus`) và nút hành động ngắn gọn.
- [x] Bỏ thanh điều hướng 4 mục (desktop & mobile), bỏ footer lặp lại và nút Quản trị nổi bật trong luồng bình chọn; thay bằng `MemberHeader` tối giản (nút quay lại theo ngữ cảnh + tên thành viên đổi tên) và đảm bảo không chồng lấn thanh cố định trên mobile.
- [x] Rút gọn toàn bộ nhãn và nút trên `LogoGalleryPage`, `LogoOptionCard`, `FullScreenImageViewer` và `ResultsPage` (ưu tiên 1–5 từ), đồng thời giữ nguyên toàn bộ chức năng, bảng màu, backend/Firestore và các cảnh báo ngắn gọn về quyền riêng tư, ghi đè phiếu, hết hạn và lỗi gửi dữ liệu.
