/**
 * Ảnh bìa tĩnh dự phòng cho hai dự án khởi tạo khi Admin chưa tải mẫu logo
 * hoặc chưa đặt ảnh đại diện trên Cloudinary (Chặng 03).
 *
 * Lưu ý: Thành viên (members), Dự án (projects) và Mẫu thiết kế logo
 * (projects/{projectId}/logos) đều sử dụng dữ liệu thực tế từ Cloud Firestore
 * và hình ảnh thực tế từ Cloudinary Free.
 */
export const PROJECT_COVER_ART_MAP: Record<string, string> = {
  'bang-ha-den-giac-ngo':
    '/src/assets/images/logo_bangha_01_1797062428917.jpg',
  'dao-phat-nay-la-lam':
    '/src/assets/images/logo_daophat_01_1797062434701.jpg',
};

export function getProjectCoverArt(slug: string): string | null {
  return PROJECT_COVER_ART_MAP[slug] ?? null;
}
