import { Loader2 } from 'lucide-react';

interface LoadingSpinnerProps {
  label?: string;
}

export function LoadingSpinner({
  label = 'Đang tải dữ liệu hiển thị...',
}: LoadingSpinnerProps) {
  return (
    <div
      className="flex flex-col items-center justify-center py-16 px-4 text-center"
      role="status"
      aria-live="polite"
    >
      <Loader2
        className="w-6 h-6 text-[#2E6B55] animate-spin"
        aria-hidden="true"
      />
      <p className="mt-3 text-sm text-[#5F665D]">{label}</p>
    </div>
  );
}

export function GallerySkeleton({ count = 3 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
      aria-busy="true"
      aria-label="Đang tải danh sách mẫu thiết kế"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl overflow-hidden animate-pulse"
        >
          <div className="aspect-[4/3] bg-[#EAE6D9]" />
          <div className="p-5 space-y-3">
            <div className="h-3.5 w-28 bg-[#EAE6D9] rounded" />
            <div className="h-5 w-44 bg-[#EAE6D9] rounded" />
            <div className="h-4 w-full bg-[#F2EFE6] rounded" />
            <div className="pt-2 h-11 w-full bg-[#EAE6D9] rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div
      className="bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl divide-y divide-[#E2DDD0] animate-pulse"
      aria-busy="true"
      aria-label="Đang tải bảng dữ liệu"
    >
      <div className="px-5 py-3.5 bg-[#F7F5EE] flex gap-6">
        <div className="h-3.5 w-32 bg-[#E8E5DD] rounded" />
        <div className="h-3.5 w-24 bg-[#E8E5DD] rounded hidden sm:block" />
        <div className="h-3.5 w-20 bg-[#E8E5DD] rounded ml-auto" />
      </div>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="px-5 py-4 flex items-center gap-6">
          <div className="h-4 w-40 bg-[#EAE6D9] rounded" />
          <div className="h-4 w-28 bg-[#F2EFE6] rounded hidden sm:block" />
          <div className="h-4 w-16 bg-[#EAE6D9] rounded ml-auto" />
        </div>
      ))}
    </div>
  );
}
