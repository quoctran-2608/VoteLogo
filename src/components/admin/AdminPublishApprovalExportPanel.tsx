import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  Globe,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  publishRoundResultsByAdmin,
  saveDesignApprovalByAdmin,
} from '../../services/firestoreService';
import type {
  ApprovalStatus,
  DesignApprovalDecision,
  ProjectRecord,
  PublishMode,
  VotingRoundRecord,
} from '../../types';
import {
  buildExportFilename,
  buildRoundExportCsv,
  buildRoundExportJson,
  JSON_IMAGE_STORAGE_NOTICE,
  triggerFileDownload,
} from '../../utils/exportRoundData';
import type { RoundAnalyticsResult } from '../../utils/resultsAnalytics';
import {
  APPROVAL_APPROVER_MAX,
  APPROVAL_REASON_MAX,
  APPROVAL_STATUS_META,
  APPROVAL_VERSION_MAX,
  formatTimestampLabel,
  PUBLISH_MODE_META,
  ROUND_STATUS_LABELS,
} from '../../utils/validation';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input, Select, Textarea } from '../ui/Input';

interface AdminPublishApprovalExportPanelProps {
  project: ProjectRecord;
  round: VotingRoundRecord;
  analytics: RoundAnalyticsResult;
  adminUid: string;
  onRoundMutated: (updates: {
    publishMode?: PublishMode;
    publishedAtMs?: number | null;
    approval?: DesignApprovalDecision | null;
  }) => void;
}

const PUBLISH_MODES: PublishMode[] = ['private', 'summary', 'detailed'];
const APPROVAL_STATUSES: ApprovalStatus[] = [
  'undecided',
  'approved',
  'revision_requested',
];

export function AdminPublishApprovalExportPanel({
  project,
  round,
  analytics,
  adminUid,
  onRoundMutated,
}: AdminPublishApprovalExportPanelProps) {
  // Publish control state
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [confirmDetailedModalOpen, setConfirmDetailedModalOpen] =
    useState(false);

  // Design approval form state (NEVER auto-populated from top-voted logo)
  const [approvalStatus, setApprovalStatus] = useState<ApprovalStatus>(
    round.approval?.status ?? 'undecided'
  );
  const [approvedOptionId, setApprovedOptionId] = useState<string>(
    round.approval?.approvedOptionId ?? ''
  );
  const [version, setVersion] = useState<string>(round.approval?.version ?? '');
  const [approverName, setApproverName] = useState<string>(
    round.approval?.approverName ?? ''
  );
  const [decisionDate, setDecisionDate] = useState<string>(
    round.approval?.decisionDate ?? ''
  );
  const [reason, setReason] = useState<string>(round.approval?.reason ?? '');
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalFeedback, setApprovalFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Export status feedback
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Reset form state whenever Admin switches to another round or approval changes
  useEffect(() => {
    setApprovalStatus(round.approval?.status ?? 'undecided');
    setApprovedOptionId(round.approval?.approvedOptionId ?? '');
    setVersion(round.approval?.version ?? '');
    setApproverName(round.approval?.approverName ?? '');
    setDecisionDate(round.approval?.decisionDate ?? '');
    setReason(round.approval?.reason ?? '');
    setPublishFeedback(null);
    setApprovalFeedback(null);
    setExportNotice(null);
    setConfirmDetailedModalOpen(false);
  }, [round.roundId, round.approval]);

  const isClosed = round.status === 'closed';

  const executePublishMode = async (nextMode: PublishMode) => {
    setPublishBusy(true);
    setPublishFeedback(null);
    try {
      const res = await publishRoundResultsByAdmin({
        projectId: project.projectId,
        round,
        analytics,
        nextPublishMode: nextMode,
        uid: adminUid,
      });

      if (!res.ok) {
        setPublishFeedback({ type: 'error', message: res.error });
        return;
      }

      const nowMs = nextMode === 'private' ? null : Date.now();
      onRoundMutated({
        publishMode: nextMode,
        publishedAtMs: nowMs,
      });

      if (nextMode === 'private') {
        setPublishFeedback({
          type: 'success',
          message:
            'Đã chuyển vòng về chế độ Riêng tư và xóa toàn bộ bản công bố thành viên.',
        });
      } else if (nextMode === 'summary') {
        setPublishFeedback({
          type: 'success',
          message:
            'Đã công bố kết quả Tổng hợp (ẩn danh). Thành viên chỉ thấy số phiếu, tỷ lệ, điểm, thứ hạng và quyết định phê duyệt; dữ liệu chi tiết đã được tách và không gửi xuống máy thành viên.',
        });
      } else {
        setPublishFeedback({
          type: 'success',
          message:
            'Đã công bố kết quả Chi tiết. Thành viên hiện có thể xem đầy đủ bảng kết quả, ma trận lựa chọn và góp ý của vòng này.',
        });
      }
    } catch (err) {
      setPublishFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Không thể cập nhật chế độ công bố kết quả.',
      });
    } finally {
      setPublishBusy(false);
      setConfirmDetailedModalOpen(false);
    }
  };

  const handleSelectPublishMode = (mode: PublishMode) => {
    if (publishBusy) return;
    if (mode !== 'private' && !isClosed) {
      setPublishFeedback({
        type: 'error',
        message:
          'Chỉ được công bố kết quả sau khi vòng bình chọn đã đóng. Hãy đóng vòng trong mục Dự án trước.',
      });
      return;
    }

    if (mode === 'detailed') {
      setConfirmDetailedModalOpen(true);
      return;
    }

    void executePublishMode(mode);
  };

  const handleSaveApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (approvalBusy) return;

    setApprovalBusy(true);
    setApprovalFeedback(null);

    try {
      const res = await saveDesignApprovalByAdmin({
        projectId: project.projectId,
        round,
        analytics,
        input: {
          status: approvalStatus,
          approvedOptionId,
          version,
          approverName,
          decisionDate,
          reason,
        },
        uid: adminUid,
      });

      if (!res.ok) {
        setApprovalFeedback({ type: 'error', message: res.error });
        return;
      }

      onRoundMutated({ approval: res.approval });
      setApprovalFeedback({
        type: 'success',
        message:
          isClosed && round.publishMode !== 'private'
            ? 'Đã lưu quyết định phê duyệt và tự động cập nhật bản công bố cho thành viên.'
            : 'Đã lưu quyết định phê duyệt thiết kế vào Firestore.',
      });
    } catch (err) {
      setApprovalFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Không thể lưu quyết định phê duyệt.',
      });
    } finally {
      setApprovalBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildRoundExportCsv({ project, analytics });
    const filename = buildExportFilename(project, round, 'csv');
    triggerFileDownload(csv, filename, 'text/csv;charset=utf-8');
    setExportNotice(
      `Đã tải xuống tệp CSV UTF-8 BOM (${filename}) với bảo vệ chống formula injection.`
    );
  };

  const handleExportJson = () => {
    const payload = buildRoundExportJson({ project, analytics });
    const json = JSON.stringify(payload, null, 2);
    const filename = buildExportFilename(project, round, 'json');
    triggerFileDownload(json, filename, 'application/json;charset=utf-8');
    setExportNotice(
      `Đã tải xuống tệp JSON (${filename}) gồm metadata, số liệu, góp ý, phê duyệt và URL ảnh tham khảo.`
    );
  };

  return (
    <div className="space-y-8">
      {/* SECTION A: RESULT PUBLISHING (3 MODES) */}
      <Card padding="lg" className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[#E2DDD0]">
          <div className="space-y-1">
            <div className="text-xs text-[#5F665D]">
              Công bố kết quả · Tách riêng dữ liệu công bố khỏi phiếu gốc
            </div>
            <h2 className="text-lg font-semibold text-[#232924]">
              Chế độ công bố cho thành viên
            </h2>
            <p className="text-sm text-[#5F665D] leading-relaxed max-w-2xl">
              Mặc định luôn ở chế độ Riêng tư. Chỉ sau khi đóng vòng, Quản trị
              viên mới có thể công bố bản Tổng hợp ẩn danh hoặc bản Chi tiết
              sang tập dữ liệu công bố riêng biệt.
            </p>
          </div>

          <div className="text-xs text-[#5F665D] sm:text-right shrink-0 space-y-1 tabular-nums">
            <div>
              Hiện tại:{' '}
              <strong className="font-semibold text-[#232924]">
                {PUBLISH_MODE_META[round.publishMode].shortLabel}
              </strong>
            </div>
            {round.publishedAtMs && round.publishMode !== 'private' && (
              <div>Công bố lúc {formatTimestampLabel(round.publishedAtMs)}</div>
            )}
          </div>
        </div>

        {!isClosed && (
          <div className="bg-[#F7F5EE] border border-[#E2DDD0] rounded-lg px-4 py-3 flex items-start gap-3 text-xs sm:text-sm text-[#5F665D]">
            <Lock
              className="w-4 h-4 text-[#2E6B55] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              Vòng này hiện ở trạng thái{' '}
              <strong className="font-semibold text-[#232924]">
                {ROUND_STATUS_LABELS[round.status]}
              </strong>
              . Hệ thống và Security Rules chỉ cho phép công bố kết quả sau khi
              vòng đã chuyển sang trạng thái{' '}
              <strong className="font-semibold text-[#232924]">Đã đóng</strong>.
              Hãy đóng vòng trong mục Dự án trước khi công bố.
            </p>
          </div>
        )}

        <div
          role="radiogroup"
          aria-label="Chọn chế độ công bố kết quả"
          className="grid grid-cols-1 md:grid-cols-3 gap-3.5"
        >
          {PUBLISH_MODES.map((mode) => {
            const meta = PUBLISH_MODE_META[mode];
            const isCurrent = round.publishMode === mode;
            const isDisabled = publishBusy || (mode !== 'private' && !isClosed);
            const Icon =
              mode === 'private' ? Lock : mode === 'summary' ? Eye : Globe;

            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={isCurrent}
                disabled={isDisabled}
                onClick={() => handleSelectPublishMode(mode)}
                className={[
                  'text-left rounded-xl border p-4 transition-colors flex flex-col justify-between gap-3 min-h-[126px]',
                  isCurrent
                    ? 'border-[#2E6B55] bg-[#EAF5EF] ring-1 ring-[#2E6B55]'
                    : 'border-[#E2DDD0] bg-[#FFFFFF] hover:border-[#C8C0AE]',
                  isDisabled
                    ? 'opacity-55 cursor-not-allowed'
                    : 'cursor-pointer',
                ].join(' ')}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#232924]">
                      <Icon
                        className={[
                          'w-4 h-4 shrink-0',
                          isCurrent ? 'text-[#2E6B55]' : 'text-[#5F665D]',
                        ].join(' ')}
                        aria-hidden="true"
                      />
                      {meta.label}
                    </span>
                  </div>
                  <p className="text-xs text-[#5F665D] leading-relaxed">
                    {meta.description}
                  </p>
                </div>

                <div className="text-xs font-medium">
                  {isCurrent ? (
                    <span className="text-[#2E6B55]">Đang áp dụng</span>
                  ) : mode === 'detailed' ? (
                    <span className="text-[#8F5D14]">
                      Yêu cầu xác nhận cảnh báo
                    </span>
                  ) : (
                    <span className="text-[#5F665D]">Chọn chế độ này</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {isClosed && round.publishMode !== 'private' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#5F665D]">
              Nếu bạn vừa tải lại số liệu hoặc cập nhật tên thành viên, có thể
              đồng bộ lại bản công bố hiện tại.
            </p>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={
                <RefreshCw
                  className={`w-3.5 h-3.5 ${publishBusy ? 'animate-spin' : ''}`}
                />
              }
              disabled={publishBusy}
              onClick={() => void executePublishMode(round.publishMode)}
            >
              {publishBusy ? 'Đang đồng bộ...' : 'Cập nhật lại bản công bố'}
            </Button>
          </div>
        )}

        {publishFeedback && (
          <div
            role={publishFeedback.type === 'error' ? 'alert' : 'status'}
            className={[
              'rounded-lg border px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm',
              publishFeedback.type === 'error'
                ? 'bg-[#FDF2F1] border-[#F0C6C2] text-[#A63429]'
                : 'bg-[#EAF5EF] border-[#B3DBC7] text-[#1F6E50]',
            ].join(' ')}
          >
            {publishFeedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{publishFeedback.message}</span>
          </div>
        )}
      </Card>

      {/* SECTION B: DESIGN APPROVAL (MANUAL AUTHORITY DECISION) */}
      <Card padding="lg" className="space-y-5">
        <div className="space-y-1 pb-4 border-b border-[#E2DDD0]">
          <div className="text-xs text-[#5F665D]">
            Ghi nhận quyết định chính thức · Không tự động chọn phương án nhiều
            phiếu nhất
          </div>
          <h2 className="text-lg font-semibold text-[#232924]">
            Phê duyệt thiết kế
          </h2>
          <p className="text-sm text-[#5F665D] leading-relaxed max-w-2xl">
            Kết quả bình chọn chỉ mang tính tham khảo. Quản trị viên ghi nhận
            quyết định thực tế từ người có thẩm quyền, hoặc đánh dấu chưa quyết
            định / yêu cầu chỉnh sửa.
          </p>
        </div>

        <form onSubmit={handleSaveApproval} className="space-y-5">
          {/* Status selector */}
          <div className="space-y-2">
            <label className="block text-sm font-medium text-[#232924]">
              Trạng thái phê duyệt
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {APPROVAL_STATUSES.map((st) => {
                const active = approvalStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setApprovalStatus(st)}
                    className={[
                      'px-4 py-3 rounded-lg border text-left transition-colors cursor-pointer min-h-[44px]',
                      active
                        ? 'border-[#2E6B55] bg-[#EAF5EF] text-[#232924] ring-1 ring-[#2E6B55]'
                        : 'border-[#E2DDD0] bg-[#FFFFFF] text-[#5F665D] hover:border-[#C8C0AE] hover:text-[#232924]',
                    ].join(' ')}
                  >
                    <div className="text-sm font-semibold text-[#232924]">
                      {APPROVAL_STATUS_META[st].label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Fixed A->Z option list, never pre-selected or sorted by top vote */}
            <Select
              id="approval-option-select"
              label={
                approvalStatus === 'approved'
                  ? 'Logo được phê duyệt *'
                  : 'Phương án liên quan (tùy chọn)'
              }
              value={approvedOptionId}
              onChange={(e) => setApprovedOptionId(e.target.value)}
              helperText="Danh sách giữ thứ tự cố định A, B, C — hệ thống không tự chọn theo số phiếu."
            >
              <option value="">-- Chưa chọn phương án --</option>
              {analytics.optionsByFixedOrder.map(({ option }) => (
                <option key={option.optionId} value={option.optionId}>
                  Phương án {option.code}
                  {option.conceptName ? ` — ${option.conceptName}` : ''}
                </option>
              ))}
            </Select>

            <Input
              id="approval-version"
              label="Phiên bản thiết kế"
              placeholder="Ví dụ: v1.2 — bản hoàn thiện cuối"
              maxLength={APPROVAL_VERSION_MAX}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />

            <Input
              id="approval-approver"
              label={
                approvalStatus === 'approved'
                  ? 'Người phê duyệt *'
                  : 'Người phê duyệt / Xác nhận (tùy chọn)'
              }
              placeholder="Ví dụ: Sư Phụ hoặc Ban biên tập"
              maxLength={APPROVAL_APPROVER_MAX}
              value={approverName}
              onChange={(e) => setApproverName(e.target.value)}
            />

            <Input
              id="approval-date"
              type="date"
              label="Ngày quyết định"
              value={decisionDate}
              onChange={(e) => setDecisionDate(e.target.value)}
            />
          </div>

          <Textarea
            id="approval-reason"
            label="Lý do phê duyệt hoặc yêu cầu chỉnh sửa (tùy chọn)"
            placeholder="Ghi chú lý do chọn phương án, các điểm cần tinh chỉnh tỷ lệ/màu sắc hoặc định hướng cho vòng tiếp theo..."
            rows={3}
            maxLength={APPROVAL_REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-[#5F665D] inline-flex items-center gap-1.5">
              <ShieldCheck
                className="w-4 h-4 text-[#2E6B55] shrink-0"
                aria-hidden="true"
              />
              Quyết định phê duyệt được lưu cùng vòng bình chọn và xuất đầy đủ
              trong CSV/JSON.
            </span>

            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={approvalBusy}
            >
              {approvalBusy ? 'Đang lưu...' : 'Lưu quyết định phê duyệt'}
            </Button>
          </div>

          {approvalFeedback && (
            <div
              role={approvalFeedback.type === 'error' ? 'alert' : 'status'}
              className={[
                'rounded-lg border px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm',
                approvalFeedback.type === 'error'
                  ? 'bg-[#FDF2F1] border-[#F0C6C2] text-[#A63429]'
                  : 'bg-[#EAF5EF] border-[#B3DBC7] text-[#1F6E50]',
              ].join(' ')}
            >
              {approvalFeedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">
                {approvalFeedback.message}
              </span>
            </div>
          )}
        </form>
      </Card>

      {/* SECTION C: DATA EXPORT (CSV UTF-8 BOM & JSON) */}
      <Card padding="lg" className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-[#5F665D]">
              Xuất dữ liệu theo từng vòng bình chọn
            </div>
            <h2 className="text-lg font-semibold text-[#232924]">
              Xuất báo cáo CSV &amp; JSON
            </h2>
            <p className="text-sm text-[#5F665D] leading-relaxed max-w-2xl">
              Bao gồm đầy đủ thành viên, lựa chọn từng logo, góp ý riêng, góp ý
              chung, bảng kết quả thống kê và quyết định phê duyệt. Tệp CSV dùng
              UTF-8 BOM (mở tiếng Việt chuẩn trên Excel) và tự động chống công
              thức độc hại (formula injection).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Button
              variant="secondary"
              size="md"
              leftIcon={<FileSpreadsheet className="w-4 h-4" />}
              onClick={handleExportCsv}
            >
              Xuất CSV (UTF-8)
            </Button>
            <Button
              variant="secondary"
              size="md"
              leftIcon={<FileJson className="w-4 h-4" />}
              onClick={handleExportJson}
            >
              Xuất JSON
            </Button>
          </div>
        </div>

        <div className="pt-3 border-t border-[#E2DDD0] flex items-start gap-2.5 text-xs text-[#5F665D]">
          <Download className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">{JSON_IMAGE_STORAGE_NOTICE}</p>
        </div>

        {exportNotice && (
          <div
            role="status"
            className="rounded-lg border border-[#B3DBC7] bg-[#EAF5EF] px-4 py-2.5 text-xs text-[#1F6E50] flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{exportNotice}</span>
          </div>
        )}
      </Card>

      {/* WARNING CONFIRMATION MODAL BEFORE PUBLISHING IN DETAILED MODE */}
      {confirmDetailedModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-detailed-publish-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => {
            if (!publishBusy) setConfirmDetailedModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-lg bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E2DDD0] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle
                  className="w-5 h-5 text-[#8F5D14] shrink-0"
                  aria-hidden="true"
                />
                <h3
                  id="confirm-detailed-publish-title"
                  className="text-base font-semibold text-[#232924]"
                >
                  Cảnh báo trước khi công bố chi tiết
                </h3>
              </div>
              <button
                type="button"
                disabled={publishBusy}
                onClick={() => setConfirmDetailedModalOpen(false)}
                aria-label="Đóng hộp thoại cảnh báo"
                className="p-1.5 text-[#5F665D] hover:text-[#232924] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-sm text-[#232924] leading-relaxed">
              <p>
                Bạn chuẩn bị công bố vòng{' '}
                <strong>
                  Vòng #{round.roundNumber} — {round.name}
                </strong>{' '}
                ở chế độ <strong>Chi tiết</strong>. Khi xác nhận:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-[#5F665D]">
                <li>
                  Mọi thành viên truy cập trang Kết quả sẽ thấy{' '}
                  <strong className="text-[#232924]">
                    tên của từng người tham gia
                  </strong>{' '}
                  cùng lựa chọn logo cụ thể trong ma trận bình chọn.
                </li>
                <li>
                  Toàn bộ{' '}
                  <strong className="text-[#232924]">
                    góp ý riêng từng logo và góp ý chung
                  </strong>{' '}
                  của mọi thành viên sẽ được hiển thị công khai trong nhóm.
                </li>
                <li>
                  Nếu chỉ muốn chia sẻ số phiếu, tỷ lệ, điểm và thứ hạng mà vẫn
                  giữ kín danh tính &amp; góp ý, hãy chọn chế độ{' '}
                  <strong className="text-[#232924]">Tổng hợp (ẩn danh)</strong>
                  .
                </li>
              </ul>
              <p className="text-xs text-[#5F665D] pt-1">
                Bạn có thể chuyển về chế độ Tổng hợp hoặc Riêng tư bất cứ lúc
                nào — bản công bố chi tiết sẽ được gỡ bỏ ngay lập tức.
              </p>
            </div>

            <div className="px-5 py-4 border-t border-[#E2DDD0] bg-[#F7F5EE] flex flex-wrap items-center justify-end gap-2.5">
              <Button
                variant="secondary"
                size="md"
                disabled={publishBusy}
                onClick={() => setConfirmDetailedModalOpen(false)}
              >
                Hủy bỏ
              </Button>
              <Button
                variant="primary"
                size="md"
                disabled={publishBusy}
                onClick={() => void executePublishMode('detailed')}
              >
                {publishBusy ? 'Đang công bố...' : 'Xác nhận công bố chi tiết'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
