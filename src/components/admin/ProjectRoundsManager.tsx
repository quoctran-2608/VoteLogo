import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Images,
  Layers,
  Lock,
  Pencil,
  Play,
  Plus,
  XCircle,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import {
  closeOrCancelRoundAtomicallyByAdmin,
  createVotingRoundByAdmin,
  duplicateRoundAsDraftByAdmin,
  openRoundAtomicallyByAdmin,
  setRoundStatusToGalleryOrDraftByAdmin,
  subscribeProjectRoundsForAdmin,
  updateVotingRoundDetailsByAdmin,
} from '../../services/firestoreService';
import type {
  AppRoute,
  ProjectRecord,
  VotingMethod,
  VotingRoundRecord,
} from '../../types';
import {
  formatDeadlineLabel,
  formatTimestampLabel,
  ROUND_INSTRUCTIONS_MAX,
  ROUND_NAME_MAX,
  ROUND_STATUS_LABELS,
  toDateTimeLocalValue,
  VOTING_METHOD_META,
} from '../../utils/validation';
import {
  canExpandRoundVotingConfig,
  getCompatiblePostResponseMethods,
  getLatestMethodChangeEntry,
  validatePostResponseMethodUpgrade,
} from '../../utils/votingMethodUpgrade';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { Input, Select, Textarea } from '../ui/Input';
import { TableSkeleton } from '../ui/LoadingState';
import { Modal } from '../ui/Modal';
import { RoundOptionsManager } from './RoundOptionsManager';

interface ProjectRoundsManagerProps {
  project: ProjectRecord;
  onBack: () => void;
  onNavigate: (route: AppRoute) => void;
}

const VOTING_METHOD_KEYS: VotingMethod[] = [
  'single_choice',
  'multiple_choice',
  'top_3_ranking',
  'multiple_with_favorite',
];

export function ProjectRoundsManager({
  project,
  onBack,
  onNavigate,
}: ProjectRoundsManagerProps) {
  const { user, authReady, isAuthorizedAdmin } = useFirebase();

  const [rounds, setRounds] = useState<VotingRoundRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [busyRoundId, setBusyRoundId] = useState<string | null>(null);
  const [managingOptionsRoundId, setManagingOptionsRoundId] = useState<
    string | null
  >(null);

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRound, setEditingRound] = useState<VotingRoundRecord | null>(
    null
  );
  const [draftName, setDraftName] = useState('');
  const [draftInstructions, setDraftInstructions] = useState('');
  const [draftMethod, setDraftMethod] = useState<VotingMethod>('single_choice');
  const [draftMaxSelections, setDraftMaxSelections] = useState('');
  const [draftDeadlineLocal, setDraftDeadlineLocal] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Status transition confirmation modal (draft / gallery / open / close / cancel)
  const [confirmAction, setConfirmAction] = useState<{
    round: VotingRoundRecord;
    type: 'draft' | 'gallery' | 'open' | 'closed' | 'cancelled';
  } | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  // Post-response compatible voting method / limit expansion confirmation modal
  const [pendingUpgradeConfirm, setPendingUpgradeConfirm] = useState<{
    round: VotingRoundRecord;
    name: string;
    instructions: string;
    votingMethod: VotingMethod;
    maxSelections: number | null;
    deadlineAtMs: number | null;
    isMethodChange: boolean;
    isLimitIncrease: boolean;
  } | null>(null);

  useEffect(() => {
    if (!authReady || !user || !isAuthorizedAdmin) return;
    setLoading(true);
    setLoadError(null);

    const unsubscribe = subscribeProjectRoundsForAdmin(
      project.projectId,
      (items) => {
        setRounds(items);
        setLoading(false);
      },
      () => {
        setLoadError('Không thể tải danh sách vòng bình chọn từ Firestore.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, isAuthorizedAdmin, project.projectId]);

  const openCreateModal = () => {
    const nextNum =
      rounds.reduce((max, r) => Math.max(max, r.roundNumber), 0) + 1;
    setEditingRound(null);
    setDraftName(`Vòng ${nextNum}`);
    setDraftInstructions('');
    setDraftMethod('single_choice');
    setDraftMaxSelections('');
    setDraftDeadlineLocal('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (round: VotingRoundRecord) => {
    setEditingRound(round);
    setDraftName(round.name);
    setDraftInstructions(round.instructions);
    setDraftMethod(round.votingMethod);
    setDraftMaxSelections(
      round.maxSelections !== null ? String(round.maxSelections) : ''
    );
    setDraftDeadlineLocal(toDateTimeLocalValue(round.deadlineAtMs));
    setFormError(null);
    setIsModalOpen(true);
  };

  const commitRoundUpdate = async (
    targetRound: VotingRoundRecord,
    payload: {
      name: string;
      instructions: string;
      votingMethod: VotingMethod;
      maxSelections: number | null;
      deadlineAtMs: number | null;
    }
  ) => {
    if (!user) return;
    setIsSaving(true);
    setFormError(null);
    try {
      const res = await updateVotingRoundDetailsByAdmin(
        project,
        targetRound,
        payload,
        user.uid
      );
      if (!res.ok) {
        setFormError(res.error);
        setPendingUpgradeConfirm(null);
        return;
      }
      setFeedbackNotice(
        res.methodExpanded
          ? `Đã mở rộng phương thức bình chọn cho “${payload.name.trim()}”. Toàn bộ phiếu và góp ý trước đó vẫn được bảo toàn nguyên vẹn.`
          : `Đã cập nhật cấu hình vòng “${payload.name.trim()}”.`
      );
      setPendingUpgradeConfirm(null);
      setIsModalOpen(false);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : 'unknown';
      const message =
        error instanceof Error && error.message
          ? error.message
          : String(error);
      console.error('[VoteLogo] Unexpected error in commitRoundUpdate', {
        operation: 'updateVotingRoundDetailsByAdmin',
        code,
        message,
        projectId: project.projectId,
        roundId: targetRound.roundId,
        fields: Object.keys(payload),
      });
      setFormError(
        `Không thể lưu cấu hình vòng bình chọn (mã lỗi: ${code}). Dữ liệu trong biểu mẫu vẫn được giữ nguyên — vui lòng kiểm tra Console để xem chi tiết.`
      );
      setPendingUpgradeConfirm(null);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setFormError(null);

    let deadlineAtMs: number | null = null;
    if (draftDeadlineLocal.trim()) {
      const parsed = new Date(draftDeadlineLocal).getTime();
      if (Number.isNaN(parsed)) {
        setFormError('Thời hạn không hợp lệ. Vui lòng chọn lại ngày và giờ.');
        return;
      }
      deadlineAtMs = parsed;
    }

    let maxSelections: number | null = null;
    const isMultiMethod =
      draftMethod === 'multiple_choice' ||
      draftMethod === 'multiple_with_favorite';
    if (isMultiMethod && draftMaxSelections.trim()) {
      const parsedLimit = Number(draftMaxSelections.trim());
      if (
        !Number.isInteger(parsedLimit) ||
        parsedLimit < 1 ||
        parsedLimit > 50
      ) {
        setFormError(
          'Giới hạn số logo được chọn phải là số nguyên từ 1 đến 50 (hoặc để trống nếu không giới hạn).'
        );
        return;
      }
      maxSelections = parsedLimit;
    }

    if (editingRound) {
      if (editingRound.hasResponses) {
        const upgradeCheck = validatePostResponseMethodUpgrade({
          roundStatus: editingRound.status,
          prevMethod: editingRound.votingMethod,
          prevMaxSelections: editingRound.maxSelections ?? null,
          nextMethod: draftMethod,
          nextMaxSelections: maxSelections,
        });
        if (!upgradeCheck.allowed) {
          setFormError(
            upgradeCheck.reason ??
              'Không hỗ trợ chuyển đổi phương thức này sau khi vòng đã có phiếu.'
          );
          return;
        }
        if (upgradeCheck.isMethodOrLimitChange) {
          setPendingUpgradeConfirm({
            round: editingRound,
            name: draftName,
            instructions: draftInstructions,
            votingMethod: draftMethod,
            maxSelections,
            deadlineAtMs,
            isMethodChange: upgradeCheck.isMethodChange,
            isLimitIncrease: upgradeCheck.isLimitIncrease,
          });
          return;
        }
      }

      await commitRoundUpdate(editingRound, {
        name: draftName,
        instructions: draftInstructions,
        votingMethod: draftMethod,
        maxSelections,
        deadlineAtMs,
      });
      return;
    }

    setIsSaving(true);
    try {
      const res = await createVotingRoundByAdmin(
        project,
        {
          name: draftName,
          instructions: draftInstructions,
          votingMethod: draftMethod,
          maxSelections,
          deadlineAtMs,
        },
        rounds,
        user.uid
      );
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setFeedbackNotice(
        `Đã tạo vòng mới “${draftName.trim()}” ở trạng thái Bản nháp.`
      );
      setIsModalOpen(false);
    } catch {
      setFormError(
        'Không thể lưu cấu hình vòng bình chọn lên Firestore. Vui lòng kiểm tra quyền quản trị.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDuplicateAsDraft = async (source: VotingRoundRecord) => {
    if (!user) return;
    setBusyRoundId(source.roundId);
    setFeedbackNotice(null);
    try {
      const res = await duplicateRoundAsDraftByAdmin(
        project,
        source,
        rounds,
        user.uid
      );
      if (res.ok) {
        setFeedbackNotice(
          res.clonedOptionCount > 0
            ? `Đã nhân bản “${source.name}” thành bản nháp mới kèm ${res.clonedOptionCount} phương án logo (tái sử dụng URL ảnh gốc, không tải lại ảnh).`
            : `Đã nhân bản cấu hình “${source.name}” thành bản nháp mới.`
        );
      } else {
        setFeedbackNotice(res.error);
      }
    } catch {
      setFeedbackNotice('Không thể nhân bản vòng bình chọn trên Firestore.');
    } finally {
      setBusyRoundId(null);
    }
  };

  const handleAttemptOpen = (round: VotingRoundRecord) => {
    setFeedbackNotice(null);
    if (project.status === 'archived') {
      setFeedbackNotice(
        'Dự án đang ở trạng thái Lưu trữ. Hãy khôi phục dự án trước khi mở vòng bình chọn.'
      );
      return;
    }
    if (round.validOptionCount < 1) {
      setFeedbackNotice(
        `Chưa thể mở bình chọn cho “${round.name}” vì vòng này hiện có 0 phương án logo hợp lệ. Hãy bấm “Phương án logo” để thêm ít nhất 1 phương án đã tải ảnh lên trước khi mở bình chọn.`
      );
      return;
    }
    setConfirmAction({ round, type: 'open' });
  };

  const handleAttemptGallery = (round: VotingRoundRecord) => {
    setFeedbackNotice(null);
    if (project.status === 'archived') {
      setFeedbackNotice(
        'Dự án đang ở trạng thái Lưu trữ. Hãy khôi phục dự án trước khi mở thưởng lãm.'
      );
      return;
    }
    if (round.hasResponses) {
      setFeedbackNotice(
        'Vòng đã có phiếu bình chọn, không thể chuyển về chế độ thưởng lãm.'
      );
      return;
    }
    setConfirmAction({ round, type: 'gallery' });
  };

  const handleConfirmTransition = async () => {
    if (!confirmAction) return;
    setIsConfirming(true);
    setFeedbackNotice(null);
    try {
      if (confirmAction.type === 'open') {
        const res = await openRoundAtomicallyByAdmin(
          project.projectId,
          confirmAction.round.roundId
        );
        if (!res.ok) {
          setFeedbackNotice(res.error);
        } else {
          setFeedbackNotice(
            `Đã mở bình chọn cho “${confirmAction.round.name}”. Các vòng bình chọn mở trước đó trong cùng dự án đã tự động đóng.`
          );
        }
      } else if (
        confirmAction.type === 'gallery' ||
        confirmAction.type === 'draft'
      ) {
        const res = await setRoundStatusToGalleryOrDraftByAdmin(
          project.projectId,
          confirmAction.round.roundId,
          confirmAction.type
        );
        if (!res.ok) {
          setFeedbackNotice(res.error);
        } else {
          setFeedbackNotice(
            confirmAction.type === 'gallery'
              ? `Đã chuyển “${confirmAction.round.name}” sang chế độ Thưởng lãm. Thành viên có thể xem toàn bộ phương án logo và chưa thể bình chọn; Admin vẫn tiếp tục chỉnh sửa nội dung bình thường.`
              : `Đã đưa “${confirmAction.round.name}” về trạng thái Bản nháp (ẩn khỏi thành viên).`
          );
        }
      } else {
        const res = await closeOrCancelRoundAtomicallyByAdmin(
          project.projectId,
          confirmAction.round.roundId,
          confirmAction.type
        );
        if (!res.ok) {
          setFeedbackNotice(res.error);
        } else {
          setFeedbackNotice(
            confirmAction.type === 'closed'
              ? `Đã đóng vòng “${confirmAction.round.name}”.`
              : `Đã hủy vòng “${confirmAction.round.name}” (vẫn giữ nguyên dữ liệu lịch sử).`
          );
        }
      }
      setConfirmAction(null);
    } catch {
      setFeedbackNotice(
        'Thao tác chuyển trạng thái bị từ chối bởi Firestore Security Rules hoặc lỗi kết nối.'
      );
      setConfirmAction(null);
    } finally {
      setIsConfirming(false);
    }
  };

  const openRound = rounds.find((r) => r.status === 'open') ?? null;
  const galleryRounds = rounds.filter((r) => r.status === 'gallery');
  const managingOptionsRound = managingOptionsRoundId
    ? rounds.find((r) => r.roundId === managingOptionsRoundId) ?? null
    : null;

  if (managingOptionsRound) {
    return (
      <RoundOptionsManager
        project={project}
        round={managingOptionsRound}
        onBack={() => setManagingOptionsRoundId(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5F665D] hover:text-[#232924] self-start cursor-pointer min-h-[36px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Danh sách dự án
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2DDD0] pb-5">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5F665D]">
              <span>Quản lý vòng bình chọn · Atomic Firestore Rules</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{rounds.length} vòng</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  openRound
                    ? 'text-[#2E6B55] font-medium'
                    : galleryRounds.length > 0
                      ? 'text-[#7A541C] font-medium'
                      : 'text-[#5F665D]'
                }
              >
                {openRound
                  ? `Đang bình chọn: ${openRound.name}`
                  : galleryRounds.length > 0
                    ? `Đang thưởng lãm: ${galleryRounds.map((r) => r.name).join(', ')}`
                    : 'Chưa có vòng đang mở'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
              {project.name}
            </h1>
            <p className="text-sm text-[#5F665D]">
              Mỗi dự án chỉ cho phép tối đa một vòng đang mở tại một thời điểm
              (đảm bảo bằng Firestore Transaction và Security Rules). Các dự án
              khác nhau vẫn có thể mở bình chọn đồng thời.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {project.isPublished && (
              <Button
                variant="secondary"
                size="md"
                rightIcon={<ExternalLink className="w-4 h-4" />}
                onClick={() =>
                  onNavigate({
                    area: 'member',
                    page: 'gallery',
                    projectSlug: project.slug,
                  })
                }
              >
                Xem trang thành viên
              </Button>
            )}
            <Button
              variant="primary"
              size="md"
              leftIcon={<Plus className="w-4 h-4" />}
              disabled={project.status === 'archived'}
              onClick={openCreateModal}
            >
              Tạo vòng bình chọn
            </Button>
          </div>
        </div>
      </div>

      {project.status === 'archived' && (
        <Card padding="sm" className="text-xs text-[#5F665D] bg-[#F7F5EE]">
          Dự án này đang ở trạng thái <strong>Đã lưu trữ</strong>. Bạn vẫn có
          thể xem lại toàn bộ lịch sử các vòng bình chọn, nhưng cần khôi phục dự
          án trước khi tạo hoặc mở vòng mới.
        </Card>
      )}

      {feedbackNotice && (
        <Card
          padding="sm"
          className="text-sm text-[#232924] bg-[#EAF3EE] border-[#2E6B55]/30"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="leading-relaxed">{feedbackNotice}</p>
            <button
              type="button"
              onClick={() => setFeedbackNotice(null)}
              className="text-xs font-medium text-[#2E6B55] hover:underline shrink-0 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </Card>
      )}

      {loadError && (
        <Card padding="sm" className="text-sm text-[#232924] bg-[#F7F5EE]">
          {loadError}
        </Card>
      )}

      {loading ? (
        <TableSkeleton rows={3} />
      ) : rounds.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title="Dự án chưa có vòng bình chọn nào"
          description="Tạo vòng bình chọn đầu tiên ở trạng thái Bản nháp để thiết lập hướng dẫn, thời hạn tùy chọn và phương thức bình chọn."
          actionLabel={
            project.status !== 'archived' ? 'Tạo vòng đầu tiên' : undefined
          }
          onAction={project.status !== 'archived' ? openCreateModal : undefined}
        />
      ) : (
        <div className="space-y-4">
          {rounds.map((round) => {
            const isBusy = busyRoundId === round.roundId;
            const methodMeta = VOTING_METHOD_META[round.votingMethod];
            const canOpenVoting =
              project.status !== 'archived' &&
              (round.status === 'draft' ||
                round.status === 'gallery' ||
                round.status === 'closed');
            const canOpenGallery =
              project.status !== 'archived' &&
              !round.hasResponses &&
              (round.status === 'draft' ||
                round.status === 'open' ||
                round.status === 'closed');
            const canReturnToDraft =
              !round.hasResponses && round.status === 'gallery';
            const hasValidOptions = round.validOptionCount >= 1;

            const latestMethodChange = getLatestMethodChangeEntry(round);
            const canExpandRound = canExpandRoundVotingConfig(round);

            return (
              <Card key={round.roundId} padding="md" className="space-y-4">
                <div className="space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5F665D] tabular-nums">
                    <span className="font-semibold text-[#232924]">
                      Vòng #{round.roundNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        round.status === 'open'
                          ? 'font-semibold text-[#2E6B55]'
                          : round.status === 'gallery'
                            ? 'font-semibold text-[#7A541C]'
                            : 'font-medium text-[#5F665D]'
                      }
                    >
                      {ROUND_STATUS_LABELS[round.status]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#232924] font-medium">
                      {methodMeta.label}
                      {(round.votingMethod === 'multiple_choice' ||
                        round.votingMethod === 'multiple_with_favorite') &&
                        (round.maxSelections !== null
                          ? ` (tối đa ${round.maxSelections})`
                          : ' (không giới hạn)')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {round.validOptionCount} phương án logo hợp lệ
                    </span>
                    {round.hasResponses && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-[#2E6B55]">
                          <Lock className="w-3 h-3" />
                          {canExpandRound
                            ? 'Đã có phản hồi (Mở rộng tương thích)'
                            : 'Đã có phản hồi (Khóa cấu hình)'}
                        </span>
                      </>
                    )}
                  </div>

                  <h2 className="text-lg font-semibold text-[#232924] break-words">
                    {round.name}
                  </h2>

                  {round.instructions ? (
                    <p className="text-sm text-[#5F665D] leading-relaxed whitespace-pre-line max-w-4xl">
                      {round.instructions}
                    </p>
                  ) : (
                    <p className="text-xs text-[#8C9187]">
                      Chưa nhập hướng dẫn bình chọn cho thành viên.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-xs text-[#5F665D]">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                      Thời hạn: {formatDeadlineLabel(round.deadlineAtMs)}
                    </span>
                    {round.clonedFromRoundId && (
                      <span>
                        · Nhân bản từ vòng trước (tái sử dụng URL ảnh gốc)
                      </span>
                    )}
                    {latestMethodChange && (
                      <span className="text-[#2E6B55]">
                        · Mở rộng phương thức:{' '}
                        {VOTING_METHOD_META[latestMethodChange.fromMethod].shortLabel}{' '}
                        → {VOTING_METHOD_META[latestMethodChange.toMethod].shortLabel}
                        {latestMethodChange.changedAtMs > 0
                          ? ` (${formatTimestampLabel(latestMethodChange.changedAtMs)})`
                          : ''}
                      </span>
                    )}
                  </div>
                </div>

                {/* Dedicated Full-Width Action Bar (prevents text squeezing on any viewport) */}
                <div className="pt-3.5 border-t border-[#E2DDD0] flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Images className="w-3.5 h-3.5" />}
                      onClick={() => setManagingOptionsRoundId(round.roundId)}
                    >
                      Phương án logo ({round.validOptionCount})
                    </Button>

                    {canOpenGallery && (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Eye className="w-3.5 h-3.5" />}
                        onClick={() => handleAttemptGallery(round)}
                      >
                        {round.status === 'open'
                          ? 'Về thưởng lãm'
                          : 'Mở thưởng lãm'}
                      </Button>
                    )}

                    {canReturnToDraft && (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<FileText className="w-3.5 h-3.5" />}
                        onClick={() =>
                          setConfirmAction({ round, type: 'draft' })
                        }
                      >
                        Về bản nháp
                      </Button>
                    )}

                    {canOpenVoting && (
                      <Button
                        variant={hasValidOptions ? 'primary' : 'secondary'}
                        size="sm"
                        leftIcon={
                          hasValidOptions ? (
                            <Play className="w-3.5 h-3.5" />
                          ) : (
                            <Lock className="w-3.5 h-3.5" />
                          )
                        }
                        onClick={() => handleAttemptOpen(round)}
                        title={
                          hasValidOptions
                            ? 'Mở vòng bình chọn này'
                            : 'Chưa thể mở khi chưa có phương án logo hợp lệ'
                        }
                      >
                        Mở bình chọn
                      </Button>
                    )}

                    {(round.status === 'open' ||
                      round.status === 'gallery') && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setConfirmAction({ round, type: 'closed' })
                        }
                      >
                        Đóng vòng
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {round.status !== 'cancelled' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Pencil className="w-3.5 h-3.5" />}
                        onClick={() => openEditModal(round)}
                      >
                        Sửa
                      </Button>
                    )}

                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Copy className="w-3.5 h-3.5" />}
                      disabled={project.status === 'archived' || isBusy}
                      isLoading={isBusy}
                      onClick={() => handleDuplicateAsDraft(round)}
                    >
                      Nhân bản bản nháp
                    </Button>

                    {(round.status === 'draft' ||
                      round.status === 'gallery' ||
                      round.status === 'open') && (
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<XCircle className="w-3.5 h-3.5" />}
                        onClick={() =>
                          setConfirmAction({ round, type: 'cancelled' })
                        }
                      >
                        Hủy vòng
                      </Button>
                    )}
                  </div>
                </div>

                {round.status === 'gallery' && (
                  <div className="pt-3 border-t border-[#E2DDD0] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E4F1D]">
                    <span>
                      Đang ở chế độ <strong>Thưởng lãm</strong>: thành viên chỉ
                      xem phương án logo, chưa thể chọn hay góp ý. Bạn vẫn có
                      thể chỉnh sửa phương án logo, thứ tự và mô tả.
                    </span>
                  </div>
                )}

                {!hasValidOptions && round.status === 'draft' && (
                  <div className="pt-3 border-t border-[#E2DDD0] flex flex-wrap items-center justify-between gap-2 text-xs text-[#5F665D]">
                    <span>
                      Điều kiện mở bình chọn: Cần có ít nhất 1 phương án logo
                      hợp lệ có ảnh.
                    </span>
                    <button
                      type="button"
                      onClick={() => setManagingOptionsRoundId(round.roundId)}
                      className="font-medium text-[#2E6B55] hover:underline cursor-pointer"
                    >
                      Thêm phương án logo ngay →
                    </button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal tạo / chỉnh sửa vòng bình chọn */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          if (!isSaving) setIsModalOpen(false);
        }}
        title={
          editingRound
            ? `Chỉnh sửa ${editingRound.name}`
            : 'Tạo vòng bình chọn mới'
        }
        subtitle={`Dự án: ${project.name} · Lưu cấu hình trực tiếp lên Firestore`}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              disabled={isSaving}
              onClick={() => setIsModalOpen(false)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="voting-round-form"
              isLoading={isSaving}
            >
              {editingRound ? 'Lưu thay đổi' : 'Tạo bản nháp vòng'}
            </Button>
          </>
        }
      >
        <form
          id="voting-round-form"
          onSubmit={handleSave}
          className="space-y-4"
        >
          <Input
            id="round-name-input"
            label="Tên vòng bình chọn"
            placeholder="Ví dụ: Vòng 1 — Lọc hướng ý tưởng chủ đạo"
            maxLength={ROUND_NAME_MAX}
            required
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
          />

          {(() => {
            const compatibleMethods = editingRound
              ? getCompatiblePostResponseMethods(editingRound)
              : VOTING_METHOD_KEYS;
            const canExpandThisRound = editingRound
              ? canExpandRoundVotingConfig(editingRound)
              : false;
            const isMethodSelectLocked =
              Boolean(editingRound?.hasResponses) &&
              compatibleMethods.length <= 1;
            const isMaxSelectionsLocked = Boolean(
              editingRound?.hasResponses &&
                (editingRound.status !== 'open' ||
                  ((editingRound.votingMethod === 'multiple_choice' ||
                    editingRound.votingMethod === 'multiple_with_favorite') &&
                    editingRound.maxSelections === null))
            );
            const limitHelperText =
              editingRound?.hasResponses &&
              editingRound.votingMethod === draftMethod &&
              editingRound.maxSelections !== null
                ? `Vòng đã có phiếu: chỉ có thể tăng giới hạn lên lớn hơn ${editingRound.maxSelections} hoặc để trống (không giới hạn).`
                : isMaxSelectionsLocked &&
                    editingRound?.hasResponses &&
                    editingRound.maxSelections === null
                  ? 'Vòng đang không giới hạn số lượng chọn nên không thể thu hẹp giới hạn sau khi đã có phiếu.'
                  : 'Nhập số nguyên từ 1 đến 50 để giới hạn số phương án mỗi thành viên được chọn trong vòng này.';

            return (
              <>
                {editingRound?.hasResponses && (
                  <div className="rounded-lg border border-[#2E6B55]/30 bg-[#EAF3EE] px-3.5 py-3 text-xs text-[#232924] leading-relaxed flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-[#2E6B55] shrink-0 mt-0.5" />
                    <div>
                      <strong>
                        Vòng này đã có phiếu / góp ý của thành viên.
                      </strong>{' '}
                      {canExpandThisRound ? (
                        <>
                          Hệ thống cho phép{' '}
                          <strong>mở rộng phương thức tương thích</strong> (từ
                          Chọn một logo sang Chọn nhiều logo hoặc Chọn nhiều &amp;
                          Ưu tiên nhất, hoặc tăng giới hạn số lượng chọn) mà
                          không làm mất hay thay đổi các phiếu cũ. Không hỗ trợ
                          chuyển ngược hoặc chuyển sang Xếp hạng Top 3.
                        </>
                      ) : (
                        <>
                          Phương thức bình chọn hiện tại không thể thu hẹp hoặc
                          chuyển đổi ngược để bảo toàn phiếu cũ (kiểm tra bởi
                          Firestore Security Rules). Bạn vẫn có thể sửa tên
                          vòng, hướng dẫn, thời hạn; nếu cần đổi phương thức
                          hoàn toàn, hãy nhân bản sang vòng mới.
                        </>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Select
                    id="round-method-select"
                    label="Phương thức bình chọn"
                    value={draftMethod}
                    disabled={isMethodSelectLocked}
                    onChange={(event) =>
                      setDraftMethod(event.target.value as VotingMethod)
                    }
                  >
                    {compatibleMethods.map((key) => {
                      const idx = VOTING_METHOD_KEYS.indexOf(key);
                      const isCurrent = editingRound?.votingMethod === key;
                      return (
                        <option key={key} value={key}>
                          {idx + 1}. {VOTING_METHOD_META[key].label}
                          {editingRound?.hasResponses && isCurrent
                            ? ' (Hiện tại)'
                            : ''}
                        </option>
                      );
                    })}
                  </Select>
                  <p className="text-xs text-[#5F665D]">
                    {VOTING_METHOD_META[draftMethod].description}
                  </p>
                </div>

                {(draftMethod === 'multiple_choice' ||
                  draftMethod === 'multiple_with_favorite') && (
                  <Input
                    id="round-max-selections-input"
                    type="number"
                    min={1}
                    max={50}
                    step={1}
                    disabled={isMaxSelectionsLocked}
                    label="Giới hạn số logo được chọn (tùy chọn)"
                    placeholder="Để trống nếu không giới hạn số lượng"
                    helperText={limitHelperText}
                    value={draftMaxSelections}
                    onChange={(event) =>
                      setDraftMaxSelections(event.target.value)
                    }
                  />
                )}
              </>
            );
          })()}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="round-deadline-input"
                className="block text-sm font-medium text-[#232924]"
              >
                Thời hạn bình chọn (tùy chọn)
              </label>
              {draftDeadlineLocal && (
                <button
                  type="button"
                  onClick={() => setDraftDeadlineLocal('')}
                  className="text-xs font-medium text-[#2E6B55] hover:underline cursor-pointer"
                >
                  Bỏ thời hạn
                </button>
              )}
            </div>
            <input
              id="round-deadline-input"
              type="datetime-local"
              value={draftDeadlineLocal}
              onChange={(event) => setDraftDeadlineLocal(event.target.value)}
              className="w-full min-h-[44px] rounded-lg bg-[#FFFFFF] border border-[#E2DDD0] px-4 text-[15px] text-[#232924] hover:border-[#C8C0AE] focus:border-[#2E6B55] focus:outline-none focus:ring-2 focus:ring-[#2E6B55]/15"
            />
            <p className="text-xs text-[#5F665D]">
              Để trống nếu không đặt giới hạn thời gian kết thúc.
            </p>
          </div>

          <Textarea
            id="round-instructions-input"
            label="Hướng dẫn dành cho thành viên"
            placeholder="Nêu tiêu chí đánh giá, lưu ý về khả năng ứng dụng trên ấn phẩm hoặc số lượng mẫu nên chọn..."
            maxLength={ROUND_INSTRUCTIONS_MAX}
            rows={4}
            value={draftInstructions}
            onChange={(event) => setDraftInstructions(event.target.value)}
          />

          {!editingRound && (
            <p className="text-xs text-[#5F665D] bg-[#F7F5EE] border border-[#E2DDD0] rounded-lg px-3.5 py-2.5">
              Vòng mới luôn khởi tạo ở trạng thái <strong>Bản nháp</strong> với
              0 phương án logo và chỉ được phép mở bình chọn sau khi có phương
              án logo hợp lệ.
            </p>
          )}

          {formError && (
            <p
              role="alert"
              className="text-xs text-[#232924] bg-[#F7F5EE] border border-[#E2DDD0] rounded-lg px-3.5 py-2.5"
            >
              {formError}
            </p>
          )}
        </form>
      </Modal>

      {/* Modal xác nhận chuyển trạng thái vòng */}
      <Modal
        isOpen={Boolean(confirmAction)}
        onClose={() => {
          if (!isConfirming) setConfirmAction(null);
        }}
        title={
          confirmAction?.type === 'gallery'
            ? 'Mở chế độ Thưởng lãm'
            : confirmAction?.type === 'draft'
              ? 'Đưa vòng về Bản nháp'
              : confirmAction?.type === 'open'
                ? 'Mở vòng bình chọn'
                : confirmAction?.type === 'closed'
                  ? 'Đóng vòng bình chọn'
                  : 'Hủy vòng bình chọn'
        }
        subtitle={confirmAction?.round.name}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              disabled={isConfirming}
              onClick={() => setConfirmAction(null)}
            >
              Quay lại
            </Button>
            <Button
              variant="primary"
              size="md"
              isLoading={isConfirming}
              onClick={handleConfirmTransition}
            >
              {confirmAction?.type === 'gallery'
                ? 'Xác nhận mở thưởng lãm'
                : confirmAction?.type === 'draft'
                  ? 'Xác nhận về bản nháp'
                  : confirmAction?.type === 'open'
                    ? 'Xác nhận mở bình chọn'
                    : confirmAction?.type === 'closed'
                      ? 'Xác nhận đóng vòng'
                      : 'Xác nhận hủy vòng'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#5F665D] leading-relaxed">
          {confirmAction?.type === 'gallery'
            ? confirmAction.round.validOptionCount < 1
              ? 'Vòng này hiện chưa có phương án logo có ảnh. Bạn vẫn có thể mở chế độ Thưởng lãm ngay và tiếp tục thêm/chỉnh sửa phương án logo; thành viên chỉ xem triển lãm và chưa thể bình chọn hay góp ý.'
              : 'Thành viên sẽ thấy dự án ở trạng thái “Đang thưởng lãm” và có thể xem toàn bộ ảnh lớn, biến thể, mockup và mô tả ý tưởng, nhưng chưa thể chọn logo hay gửi góp ý. Bạn vẫn có thể tiếp tục chỉnh sửa nội dung phương án logo trước khi mở bình chọn.'
            : confirmAction?.type === 'draft'
              ? 'Vòng sẽ quay về trạng thái Bản nháp và tạm ẩn khỏi danh sách thưởng lãm của thành viên. Toàn bộ phương án logo và cấu hình vẫn được giữ nguyên.'
              : confirmAction?.type === 'open'
                ? 'Thao tác này dùng Firestore Atomic Transaction để mở bình chọn cho vòng này và tự động đóng vòng đang mở trước đó (nếu có) trong cùng dự án. Từ thời điểm nhận phiếu đầu tiên, cấu hình vòng và danh sách phương án sẽ được khóa có chọn lọc (vẫn có thể bổ sung ảnh minh họa cho phương án hiện có).'
                : confirmAction?.type === 'closed'
                  ? 'Vòng sẽ chuyển sang trạng thái Đã đóng và ngừng hiển thị mở thưởng lãm / bình chọn. Toàn bộ dữ liệu cấu hình và lịch sử vẫn được bảo toàn.'
                  : 'Vòng sẽ chuyển sang trạng thái Đã hủy và không thể mở lại trực tiếp (bạn vẫn có thể nhân bản thành bản nháp mới bất kỳ lúc nào).'}
        </p>
      </Modal>

      {/* Modal xác nhận mở rộng phương thức bình chọn sau khi đã có phiếu */}
      <Modal
        isOpen={Boolean(pendingUpgradeConfirm)}
        onClose={() => {
          if (!isSaving) setPendingUpgradeConfirm(null);
        }}
        title="Xác nhận mở rộng phương thức bình chọn"
        subtitle={pendingUpgradeConfirm?.round.name}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              disabled={isSaving}
              onClick={() => setPendingUpgradeConfirm(null)}
            >
              Quay lại
            </Button>
            <Button
              variant="primary"
              size="md"
              isLoading={isSaving}
              onClick={() => {
                if (!pendingUpgradeConfirm) return;
                void commitRoundUpdate(pendingUpgradeConfirm.round, {
                  name: pendingUpgradeConfirm.name,
                  instructions: pendingUpgradeConfirm.instructions,
                  votingMethod: pendingUpgradeConfirm.votingMethod,
                  maxSelections: pendingUpgradeConfirm.maxSelections,
                  deadlineAtMs: pendingUpgradeConfirm.deadlineAtMs,
                });
              }}
            >
              Xác nhận mở rộng
            </Button>
          </>
        }
      >
        {pendingUpgradeConfirm && (
          <div className="space-y-4 text-sm text-[#232924]">
            <p className="leading-relaxed">
              Phương thức bình chọn sẽ được mở rộng. Các phiếu và góp ý đã gửi
              vẫn được giữ nguyên. Thành viên có thể quay lại để bổ sung hoặc
              chỉnh sửa lựa chọn.
            </p>

            <div className="rounded-lg border border-[#E2DDD0] bg-[#F7F5EE] p-3.5 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#5F665D]">Hiện tại:</span>
                <span className="font-medium text-[#232924]">
                  {
                    VOTING_METHOD_META[pendingUpgradeConfirm.round.votingMethod]
                      .label
                  }
                  {(pendingUpgradeConfirm.round.votingMethod ===
                    'multiple_choice' ||
                    pendingUpgradeConfirm.round.votingMethod ===
                      'multiple_with_favorite') &&
                    (pendingUpgradeConfirm.round.maxSelections !== null
                      ? ` (tối đa ${pendingUpgradeConfirm.round.maxSelections})`
                      : ' (không giới hạn)')}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#5F665D]">Sau khi mở rộng:</span>
                <span className="font-semibold text-[#2E6B55]">
                  {VOTING_METHOD_META[pendingUpgradeConfirm.votingMethod].label}
                  {(pendingUpgradeConfirm.votingMethod === 'multiple_choice' ||
                    pendingUpgradeConfirm.votingMethod ===
                      'multiple_with_favorite') &&
                    (pendingUpgradeConfirm.maxSelections !== null
                      ? ` (tối đa ${pendingUpgradeConfirm.maxSelections})`
                      : ' (không giới hạn)')}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-[#2E6B55]/25 bg-[#EAF3EE]/60 p-3.5 text-xs text-[#232924] leading-relaxed space-y-1">
              <div className="font-semibold text-[#2E6B55]">
                Lưu ý về thống kê giữa phiếu cũ và phiếu mới
              </div>
              <p>
                Các phiếu đã gửi theo phương thức trước không bị chỉnh sửa hay
                xóa.{' '}
                {pendingUpgradeConfirm.round.votingMethod === 'single_choice' &&
                pendingUpgradeConfirm.votingMethod === 'multiple_with_favorite'
                  ? 'Trong bảng tổng hợp, lựa chọn duy nhất của phiếu cũ sẽ được hiểu là phương án ưu tiên nhất (hiển thị tách biệt với phiếu đã xác nhận ưu tiên trực tiếp theo phương thức mới). Các phiếu chỉ góp ý hoặc chưa chọn mẫu phù hợp không bị gán ưu tiên.'
                  : 'Trong bảng tổng hợp, tất cả phiếu cũ và phiếu mới đều được cộng gộp đúng mẫu số thành viên tham gia, không tính trùng và không loại bỏ phiếu cũ.'}
              </p>
              <p className="text-[#5F665D]">
                Lưu ý: Sau khi mở rộng, hệ thống không cho phép chuyển ngược về
                phương thức hẹp hơn trong cùng vòng này.
              </p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
