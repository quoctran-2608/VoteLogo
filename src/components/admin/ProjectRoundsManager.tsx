import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Copy,
  ExternalLink,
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
  ROUND_INSTRUCTIONS_MAX,
  ROUND_NAME_MAX,
  ROUND_STATUS_LABELS,
  toDateTimeLocalValue,
  VOTING_METHOD_META,
} from '../../utils/validation';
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

  // Status transition confirmation modal (close / cancel / open)
  const [confirmAction, setConfirmAction] = useState<{
    round: VotingRoundRecord;
    type: 'open' | 'closed' | 'cancelled';
  } | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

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

    setIsSaving(true);
    try {
      if (editingRound) {
        const res = await updateVotingRoundDetailsByAdmin(
          project,
          editingRound,
          {
            name: draftName,
            instructions: draftInstructions,
            votingMethod: draftMethod,
            maxSelections,
            deadlineAtMs,
          }
        );
        if (!res.ok) {
          setFormError(res.error);
          return;
        }
        setFeedbackNotice(`Đã cập nhật cấu hình vòng “${draftName.trim()}”.`);
      } else {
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
      }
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
        `Chưa thể mở “${round.name}” vì vòng này hiện có 0 phương án logo hợp lệ. Hãy bấm “Phương án logo” để thêm ít nhất 1 phương án đã tải ảnh lên trước khi mở vòng.`
      );
      return;
    }
    setConfirmAction({ round, type: 'open' });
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
            `Đã mở vòng “${confirmAction.round.name}” (atomic transaction). Các vòng mở trước đó trong cùng dự án đã tự động đóng.`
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
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#73736D] hover:text-[#262626] self-start cursor-pointer min-h-[36px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Danh sách dự án
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E5E2DA] pb-5">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#73736D]">
              <span>Quản lý vòng bình chọn · Atomic Firestore Rules</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{rounds.length} vòng</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  openRound ? 'text-[#536B5D] font-medium' : 'text-[#73736D]'
                }
              >
                {openRound
                  ? `Đang mở: ${openRound.name}`
                  : 'Chưa có vòng đang mở'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#262626]">
              {project.name}
            </h1>
            <p className="text-sm text-[#73736D]">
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
        <Card padding="sm" className="text-xs text-[#73736D] bg-[#FAF9F6]">
          Dự án này đang ở trạng thái <strong>Đã lưu trữ</strong>. Bạn vẫn có
          thể xem lại toàn bộ lịch sử các vòng bình chọn, nhưng cần khôi phục dự
          án trước khi tạo hoặc mở vòng mới.
        </Card>
      )}

      {feedbackNotice && (
        <Card
          padding="sm"
          className="text-sm text-[#262626] bg-[#EEF2EF] border-[#536B5D]/30"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="leading-relaxed">{feedbackNotice}</p>
            <button
              type="button"
              onClick={() => setFeedbackNotice(null)}
              className="text-xs font-medium text-[#536B5D] hover:underline shrink-0 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </Card>
      )}

      {loadError && (
        <Card padding="sm" className="text-sm text-[#262626] bg-[#FAF9F6]">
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
            const canOpen =
              project.status !== 'archived' &&
              (round.status === 'draft' || round.status === 'closed');
            const hasValidOptions = round.validOptionCount >= 1;

            return (
              <Card key={round.roundId} padding="md" className="space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#73736D] tabular-nums">
                      <span className="font-semibold text-[#262626]">
                        Vòng #{round.roundNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          round.status === 'open'
                            ? 'font-semibold text-[#536B5D]'
                            : 'font-medium text-[#73736D]'
                        }
                      >
                        {ROUND_STATUS_LABELS[round.status]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#262626] font-medium">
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
                          <span className="inline-flex items-center gap-1 font-medium text-[#536B5D]">
                            <Lock className="w-3 h-3" />
                            Đã có phản hồi (Khóa cấu hình)
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="text-lg font-semibold text-[#262626]">
                      {round.name}
                    </h2>

                    {round.instructions ? (
                      <p className="text-sm text-[#73736D] leading-relaxed whitespace-pre-line">
                        {round.instructions}
                      </p>
                    ) : (
                      <p className="text-xs text-[#9A9890]">
                        Chưa nhập hướng dẫn bình chọn cho thành viên.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs text-[#73736D]">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarClock className="w-3.5 h-3.5" />
                        Thời hạn: {formatDeadlineLabel(round.deadlineAtMs)}
                      </span>
                      {round.clonedFromRoundId && (
                        <span>
                          · Nhân bản từ vòng trước (tái sử dụng URL ảnh gốc)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Images className="w-3.5 h-3.5" />}
                      onClick={() => setManagingOptionsRoundId(round.roundId)}
                    >
                      Phương án logo ({round.validOptionCount})
                    </Button>

                    {canOpen && (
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

                    {round.status === 'open' && (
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

                    {(round.status === 'draft' || round.status === 'open') && (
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
                  </div>
                </div>

                {!hasValidOptions && round.status === 'draft' && (
                  <div className="pt-3 border-t border-[#E5E2DA] flex flex-wrap items-center justify-between gap-2 text-xs text-[#73736D]">
                    <span>
                      Điều kiện mở vòng: Cần có ít nhất 1 phương án logo hợp lệ
                      có ảnh.
                    </span>
                    <button
                      type="button"
                      onClick={() => setManagingOptionsRoundId(round.roundId)}
                      className="font-medium text-[#536B5D] hover:underline cursor-pointer"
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

          {editingRound?.hasResponses && (
            <div className="rounded-lg border border-[#536B5D]/30 bg-[#EEF2EF] px-3.5 py-3 text-xs text-[#262626] leading-relaxed flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-[#536B5D] shrink-0 mt-0.5" />
              <div>
                <strong>Vòng này đã có phiếu / góp ý của thành viên.</strong>{' '}
                Phương thức bình chọn, giới hạn lựa chọn và bộ phương án logo đã
                được khóa để bảo toàn tính công bằng (kiểm tra bởi Firestore
                Security Rules). Bạn vẫn có thể sửa tên vòng, hướng dẫn hoặc
                thời hạn; nếu cần thay đổi thiết kế hoặc phương thức, hãy nhân
                bản sang vòng mới.
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Select
              id="round-method-select"
              label="Phương thức bình chọn"
              value={draftMethod}
              disabled={Boolean(editingRound?.hasResponses)}
              onChange={(event) =>
                setDraftMethod(event.target.value as VotingMethod)
              }
            >
              {VOTING_METHOD_KEYS.map((key, idx) => (
                <option key={key} value={key}>
                  {idx + 1}. {VOTING_METHOD_META[key].label}
                </option>
              ))}
            </Select>
            <p className="text-xs text-[#73736D]">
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
              disabled={Boolean(editingRound?.hasResponses)}
              label="Giới hạn số logo được chọn (tùy chọn)"
              placeholder="Để trống nếu không giới hạn số lượng"
              helperText="Nhập số nguyên từ 1 đến 50 để giới hạn số phương án mỗi thành viên được chọn trong vòng này."
              value={draftMaxSelections}
              onChange={(event) => setDraftMaxSelections(event.target.value)}
            />
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="round-deadline-input"
                className="block text-sm font-medium text-[#262626]"
              >
                Thời hạn bình chọn (tùy chọn)
              </label>
              {draftDeadlineLocal && (
                <button
                  type="button"
                  onClick={() => setDraftDeadlineLocal('')}
                  className="text-xs font-medium text-[#536B5D] hover:underline cursor-pointer"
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
              className="w-full min-h-[44px] rounded-lg bg-[#FFFFFF] border border-[#E5E2DA] px-4 text-[15px] text-[#262626] hover:border-[#CFCAC0] focus:border-[#536B5D] focus:outline-none focus:ring-2 focus:ring-[#536B5D]/15"
            />
            <p className="text-xs text-[#73736D]">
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
            <p className="text-xs text-[#73736D] bg-[#FAF9F6] border border-[#E5E2DA] rounded-lg px-3.5 py-2.5">
              Vòng mới luôn khởi tạo ở trạng thái <strong>Bản nháp</strong> với
              0 phương án logo và chỉ được phép mở bình chọn sau khi có phương
              án logo hợp lệ.
            </p>
          )}

          {formError && (
            <p
              role="alert"
              className="text-xs text-[#262626] bg-[#FAF9F6] border border-[#E5E2DA] rounded-lg px-3.5 py-2.5"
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
          confirmAction?.type === 'open'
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
              {confirmAction?.type === 'open'
                ? 'Xác nhận mở vòng'
                : confirmAction?.type === 'closed'
                  ? 'Xác nhận đóng vòng'
                  : 'Xác nhận hủy vòng'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#73736D] leading-relaxed">
          {confirmAction?.type === 'open'
            ? 'Thao tác này dùng Firestore Atomic Transaction để mở vòng này và tự động đóng vòng đang mở trước đó (nếu có) trong cùng dự án.'
            : confirmAction?.type === 'closed'
              ? 'Vòng bình chọn sẽ chuyển sang trạng thái Đã đóng và ngừng nhận lượt chọn mới. Toàn bộ dữ liệu cấu hình và lịch sử vẫn được bảo toàn.'
              : 'Vòng bình chọn sẽ chuyển sang trạng thái Đã hủy và không thể mở lại trực tiếp (bạn vẫn có thể nhân bản thành bản nháp mới bất kỳ lúc nào).'}
        </p>
      </Modal>
    </div>
  );
}
