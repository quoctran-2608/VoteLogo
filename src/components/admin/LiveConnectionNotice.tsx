import { AlertTriangle, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { LiveConnectionState } from '../../hooks/useAdminLiveVoting';
import { formatExactTimeVi, formatRelativeTimeVi } from '../../utils/liveVotingFeed';
import { Button } from '../ui/Button';

interface LiveConnectionNoticeProps {
  connectionState: LiveConnectionState;
  lastSyncedAtMs: number | null;
  error: string | null;
  truncationWarnings: string[];
  refreshing: boolean;
  nowMs: number;
  onRefresh: () => void;
  onRetry: () => void;
  snapshotLabel?: string;
}

export function LiveConnectionNotice({
  connectionState,
  lastSyncedAtMs,
  error,
  truncationWarnings,
  refreshing,
  nowMs,
  onRefresh,
  onRetry,
  snapshotLabel = 'Vòng không mở — đang xem số liệu theo yêu cầu',
}: LiveConnectionNoticeProps) {
  const statusConfig = (() => {
    switch (connectionState) {
      case 'live':
        return {
          icon: <Wifi className="w-3.5 h-3.5 text-[#2E6B55]" />,
          text: 'Cập nhật trực tiếp',
          textClass: 'text-[#2E6B55]',
        };
      case 'connecting':
        return {
          icon: <RefreshCw className="w-3.5 h-3.5 text-[#5F665D] animate-spin" />,
          text: 'Đang kết nối dữ liệu trực tiếp...',
          textClass: 'text-[#5F665D]',
        };
      case 'offline_cached':
        return {
          icon: <WifiOff className="w-3.5 h-3.5 text-[#8F5D14]" />,
          text: 'Mất kết nối tạm thời — đang giữ số liệu gần nhất',
          textClass: 'text-[#8F5D14]',
        };
      case 'error':
        return {
          icon: <WifiOff className="w-3.5 h-3.5 text-[#A63429]" />,
          text: 'Gián đoạn đồng bộ — đang giữ số liệu gần nhất',
          textClass: 'text-[#A63429]',
        };
      case 'snapshot':
        return {
          icon: null,
          text: snapshotLabel,
          textClass: 'text-[#5F665D]',
        };
      default:
        return {
          icon: null,
          text: 'Chưa có vòng đang theo dõi',
          textClass: 'text-[#7A8177]',
        };
    }
  })();

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3 py-2 border-y border-[#EAE6D9]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 font-medium ${statusConfig.textClass}`}
          >
            {statusConfig.icon}
            {statusConfig.text}
          </span>
          {lastSyncedAtMs && (
            <>
              <span className="text-[#C6C1B5]" aria-hidden="true">
                ·
              </span>
              <span
                className="text-[#6E756B] tabular-nums"
                title={formatExactTimeVi(lastSyncedAtMs)}
              >
                Đồng bộ {formatRelativeTimeVi(lastSyncedAtMs, nowMs)} (
                {formatExactTimeVi(lastSyncedAtMs)})
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {(connectionState === 'error' ||
            connectionState === 'offline_cached') && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onRetry}
              disabled={refreshing}
            >
              Thử kết nối lại
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={onRefresh}
            disabled={refreshing || connectionState === 'idle'}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            {refreshing ? 'Đang tải...' : 'Tải lại số liệu'}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#E7C2BD] bg-[#FCF4F3] px-3.5 py-2.5 text-xs text-[#A63429] flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="font-semibold underline underline-offset-2 hover:text-[#7E251C]"
          >
            Thử lại
          </button>
        </div>
      )}

      {truncationWarnings.length > 0 && (
        <div className="rounded-lg border border-[#E8D5B5] bg-[#FDF8EE] px-3.5 py-2.5 text-xs text-[#7D5212] space-y-1">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Cảnh báo giới hạn truy vấn dữ liệu</span>
          </div>
          {truncationWarnings.map((warning) => (
            <p key={warning} className="leading-relaxed">
              {warning}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
