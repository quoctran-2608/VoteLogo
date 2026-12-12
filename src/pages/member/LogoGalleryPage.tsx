import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Images,
  Layers,
  Lock,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
  Slash,
  Star,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { getCloudinaryThumbnailUrl } from '../../services/cloudinaryService';
import {
  fetchOwnBallotForSession,
  submitBallotAtomically,
  subscribeMemberParticipationStatus,
  subscribeProjectOpenRound,
  subscribeRoundActiveOptions,
} from '../../services/firestoreService';
import type {
  AppRoute,
  BallotRecord,
  LogoOptionRecord,
  ParticipationState,
  ParticipationStatusRecord,
  SubmittedParticipationState,
  VotingRoundRecord,
} from '../../types';
import {
  formatDeadlineLabel,
  formatTimestampLabel,
  GENERAL_COMMENT_MAX,
  PARTICIPATION_STATUS_LABELS,
  VOTING_METHOD_META,
} from '../../utils/validation';
import {
  applySetGeneralComment,
  applySetLogoComment,
  applySetTop3Rank,
  applyToggleFavoriteOption,
  applyToggleNoneSuitable,
  applyToggleOptionSelection,
  buildDraftSelectionLabels,
  clearVotingDraft,
  createEmptyVotingDraft,
  deriveParticipationState,
  getDraftCommentCounts,
  getDraftSelectedCount,
  getOptionRankIndex,
  getTrimmedLogoComments,
  getVotingMethodInstructionLine,
  hasAnyDraftContent,
  hydrateDraftFromBallot,
  loadVotingDraft,
  reconcileDraftWithRound,
  saveVotingDraft,
  TOP3_POINTS,
  type Top3RankIndex,
  type VotingDraftState,
} from '../../utils/votingDraft';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Modal } from '../../components/ui/Modal';
import { GallerySkeleton } from '../../components/ui/LoadingState';
import { EmptyState } from '../../components/ui/EmptyState';
import { LogoOptionCard } from '../../components/member/LogoOptionCard';
import { FullScreenImageViewer } from '../../components/member/FullScreenImageViewer';

interface LogoGalleryPageProps {
  projectSlug: string;
  onNavigate: (route: AppRoute) => void;
}

export function LogoGalleryPage({
  projectSlug,
  onNavigate,
}: LogoGalleryPageProps) {
  const { authReady, user, selectedMember, projects, projectsLoading } =
    useFirebase();

  const project =
    projects.find((p) => p.slug === projectSlug) ?? projects[0] ?? null;

  const [openRound, setOpenRound] = useState<VotingRoundRecord | null>(null);
  const [roundLoading, setRoundLoading] = useState(true);

  const [options, setOptions] = useState<LogoOptionRecord[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  // Separated participationStatus (zero ballot content) & same-session own ballot
  const [participationStatus, setParticipationStatus] =
    useState<ParticipationStatusRecord | null>(null);
  const [participationLoading, setParticipationLoading] = useState(false);
  const [ownSubmittedBallot, setOwnSubmittedBallot] =
    useState<BallotRecord | null>(null);
  const hydratedBallotMarkerRef = useRef<string>('');

  // Local draft state keyed by memberId + roundId
  const [draft, setDraft] = useState<VotingDraftState>(() =>
    createEmptyVotingDraft('', '', 'single_choice')
  );
  const [draftWarning, setDraftWarning] = useState<string | null>(null);

  // Submission confirmation modal & real Firestore write state
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedBanner, setConfirmedBanner] = useState<{
    status: SubmittedParticipationState;
    submittedAtMs: number;
    replacedExisting: boolean;
  } | null>(null);

  // Clock tick for client-side deadline feedback (server enforces request.time <= deadlineAt)
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Full-screen viewer state
  const [viewerState, setViewerState] = useState<{
    optionId: string;
    imageIndex: number;
  } | null>(null);

  const activeMemberId = selectedMember?.memberId ?? '';

  // Keep client-side deadline indicator fresh
  useEffect(() => {
    if (!openRound?.deadlineAtMs) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, [openRound?.deadlineAtMs]);

  // Auto-discover the single open voting round for the selected project
  useEffect(() => {
    if (!authReady || !user || !project) {
      setOpenRound(null);
      setRoundLoading(false);
      return;
    }

    setRoundLoading(true);
    setDraftWarning(null);
    setViewerState(null);
    setIsSubmitModalOpen(false);
    setSubmitError(null);
    setConfirmedBanner(null);

    const unsubscribeRound = subscribeProjectOpenRound(
      project.projectId,
      (foundRound) => {
        setOpenRound(foundRound);
        setRoundLoading(false);
      },
      () => {
        setOpenRound(null);
        setRoundLoading(false);
      }
    );

    return () => unsubscribeRound();
  }, [authReady, user, project]);

  // Subscribe to active options in fixed Admin order (sortOrder, then code)
  useEffect(() => {
    if (!authReady || !user || !project || !openRound) {
      setOptions([]);
      setOptionsLoading(false);
      setViewerState(null);
      return;
    }

    setOptionsLoading(true);
    setOptionsError(null);

    const unsubscribe = subscribeRoundActiveOptions(
      project.projectId,
      openRound.roundId,
      (items) => {
        setOptions(items.filter((item) => item.images.length > 0));
        setOptionsLoading(false);
      },
      () => {
        setOptionsError(
          'Không thể tải danh sách phương án logo của vòng đang mở. Vui lòng thử lại.'
        );
        setOptionsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, project, openRound]);

  // Subscribe to separated participationStatus/{memberId} (NEVER reads ballots directly)
  useEffect(() => {
    if (!authReady || !user || !project || !openRound || !activeMemberId) {
      setParticipationStatus(null);
      setOwnSubmittedBallot(null);
      setParticipationLoading(false);
      hydratedBallotMarkerRef.current = '';
      return;
    }

    setParticipationLoading(true);
    setOwnSubmittedBallot(null);
    setConfirmedBanner(null);
    hydratedBallotMarkerRef.current = '';

    const unsubscribe = subscribeMemberParticipationStatus(
      project.projectId,
      openRound.roundId,
      activeMemberId,
      (statusDoc) => {
        setParticipationStatus(statusDoc);
        setParticipationLoading(false);
      },
      () => {
        setParticipationStatus(null);
        setParticipationLoading(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, project, openRound?.roundId, activeMemberId]);

  // Same-session read-back ONLY: fetch private ballot ONLY when sessionOwnerUid === user.uid
  useEffect(() => {
    if (!authReady || !user || !project || !openRound || !activeMemberId) {
      return;
    }

    if (
      !participationStatus ||
      participationStatus.sessionOwnerUid !== user.uid
    ) {
      // Different session or not yet participated -> NEVER read private ballots/{memberId}
      setOwnSubmittedBallot(null);
      return;
    }

    const marker = `${openRound.roundId}:${activeMemberId}:${participationStatus.updatedAtMs ?? 0}`;
    let cancelled = false;

    void (async () => {
      try {
        const ballot = await fetchOwnBallotForSession(
          project.projectId,
          openRound.roundId,
          activeMemberId
        );
        if (cancelled) return;
        setOwnSubmittedBallot(ballot);

        // Hydrate editor once per submitted version if no newer unsaved draft edits exist
        if (ballot && hydratedBallotMarkerRef.current !== marker) {
          hydratedBallotMarkerRef.current = marker;
          const existingLocal = loadVotingDraft(
            activeMemberId,
            openRound.roundId,
            openRound.votingMethod
          );
          const localHasContent = hasAnyDraftContent(existingLocal);
          const ballotTime = ballot.updatedAtMs ?? 0;
          if (!localHasContent || existingLocal.updatedAtMs <= ballotTime) {
            const hydrated = hydrateDraftFromBallot(ballot);
            setDraft(hydrated);
            saveVotingDraft(hydrated);
          }
        }
      } catch {
        if (!cancelled) {
          setOwnSubmittedBallot(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    user,
    project,
    openRound?.roundId,
    openRound?.votingMethod,
    activeMemberId,
    participationStatus,
  ]);

  // Load saved local draft whenever memberId or openRound changes
  useEffect(() => {
    if (!openRound || !activeMemberId) {
      setDraft(
        createEmptyVotingDraft(
          activeMemberId,
          openRound?.roundId ?? '',
          openRound?.votingMethod ?? 'single_choice'
        )
      );
      return;
    }

    const loaded = loadVotingDraft(
      activeMemberId,
      openRound.roundId,
      openRound.votingMethod
    );
    setDraft(loaded);
    setDraftWarning(null);
  }, [activeMemberId, openRound?.roundId, openRound?.votingMethod]);

  // Reconcile draft against live active options & round settings (without overwriting while loading)
  useEffect(() => {
    if (!openRound || !activeMemberId || optionsLoading) return;
    const validIds = new Set(options.map((opt) => opt.optionId));

    setDraft((prev) => {
      if (
        prev.memberId !== activeMemberId ||
        prev.roundId !== openRound.roundId
      ) {
        return prev;
      }
      const reconciled = reconcileDraftWithRound(
        prev,
        validIds,
        openRound.votingMethod,
        openRound.maxSelections
      );
      const changed =
        JSON.stringify(reconciled.selectedOptionIds) !==
          JSON.stringify(prev.selectedOptionIds) ||
        JSON.stringify(reconciled.top3Rankings) !==
          JSON.stringify(prev.top3Rankings) ||
        JSON.stringify(reconciled.logoComments) !==
          JSON.stringify(prev.logoComments) ||
        reconciled.favoriteOptionId !== prev.favoriteOptionId ||
        reconciled.noneSelected !== prev.noneSelected ||
        reconciled.votingMethod !== prev.votingMethod;

      if (changed) {
        saveVotingDraft(reconciled);
        return reconciled;
      }
      return prev;
    });
  }, [
    activeMemberId,
    openRound?.roundId,
    openRound?.votingMethod,
    openRound?.maxSelections,
    options,
    optionsLoading,
  ]);

  const commitDraftUpdate = (nextDraft: VotingDraftState, warning?: string) => {
    setDraft(nextDraft);
    setDraftWarning(warning ?? null);
    setSubmitError(null);
    if (nextDraft.memberId && nextDraft.roundId) {
      saveVotingDraft(nextDraft);
    }
  };

  const ensureMemberBeforeEdit = (): boolean => {
    if (!activeMemberId) {
      setDraftWarning(
        'Vui lòng chọn tên thành viên trước để hệ thống lưu bản nháp lựa chọn và góp ý của bạn.'
      );
      return false;
    }
    return true;
  };

  const handleToggleSelect = (optionId: string) => {
    if (!openRound || !ensureMemberBeforeEdit()) return;
    const result = applyToggleOptionSelection(
      draft,
      optionId,
      openRound.votingMethod,
      openRound.maxSelections
    );
    commitDraftUpdate(result.draft, result.warning);
  };

  const handleToggleFavorite = (optionId: string) => {
    if (!openRound || !ensureMemberBeforeEdit()) return;
    const result = applyToggleFavoriteOption(
      draft,
      optionId,
      openRound.maxSelections
    );
    commitDraftUpdate(result.draft, result.warning);
  };

  const handleSetRank = (optionId: string, rankIndex: Top3RankIndex) => {
    if (!openRound || !ensureMemberBeforeEdit()) return;
    const result = applySetTop3Rank(draft, optionId, rankIndex);
    commitDraftUpdate(result.draft, result.warning);
  };

  const handleToggleNoneSuitable = () => {
    if (!openRound || !ensureMemberBeforeEdit()) return;
    const result = applyToggleNoneSuitable(draft);
    commitDraftUpdate(result.draft, result.warning);
  };

  const handleChangeLogoComment = (optionId: string, text: string) => {
    if (!openRound || !ensureMemberBeforeEdit()) return;
    const next = applySetLogoComment(draft, optionId, text);
    commitDraftUpdate(next);
  };

  const handleChangeGeneralComment = (text: string) => {
    if (!openRound || !ensureMemberBeforeEdit()) return;
    const next = applySetGeneralComment(draft, text);
    commitDraftUpdate(next);
  };

  const handleResetDraft = () => {
    if (!openRound || !activeMemberId) return;
    clearVotingDraft(activeMemberId, openRound.roundId);
    setDraft(
      createEmptyVotingDraft(
        activeMemberId,
        openRound.roundId,
        openRound.votingMethod
      )
    );
    setDraftWarning(null);
    setSubmitError(null);
    setIsSubmitModalOpen(false);
  };

  const handleRestoreOwnSubmittedBallot = () => {
    if (!ownSubmittedBallot) return;
    const hydrated = hydrateDraftFromBallot(ownSubmittedBallot);
    commitDraftUpdate(hydrated);
  };

  const optionById = useMemo(
    () => new Map(options.map((opt) => [opt.optionId, opt])),
    [options]
  );

  const validOptionIds = useMemo(
    () => new Set(options.map((opt) => opt.optionId)),
    [options]
  );

  const viewingOption = viewerState
    ? optionById.get(viewerState.optionId) ?? null
    : null;

  const isDeadlinePassed = Boolean(
    openRound?.deadlineAtMs && nowMs > openRound.deadlineAtMs
  );

  const handleConfirmSubmitBallot = async () => {
    if (!project || !openRound || !selectedMember || !user) return;

    setSubmitError(null);
    setIsSubmitting(true);
    const hadExisting = Boolean(participationStatus);

    try {
      const result = await submitBallotAtomically({
        project,
        round: openRound,
        member: selectedMember,
        draft,
        validOptionIds,
        uid: user.uid,
      });

      if (!result.ok) {
        // Keep local draft 100% intact and NEVER show success
        setSubmitError(result.error);
        return;
      }

      // Firestore confirmed the atomic write!
      setIsSubmitModalOpen(false);
      setConfirmedBanner({
        status: result.participationState,
        submittedAtMs: result.submittedAtMs,
        replacedExisting: hadExisting,
      });
      setDraftWarning(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (projectsLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <GallerySkeleton count={3} />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <EmptyState
          icon={<Images className="w-5 h-5" />}
          title="Chưa tìm thấy dự án"
          description="Quay lại danh sách dự án để chọn dự án đang mở."
          actionLabel="Về danh sách dự án"
          onAction={() => onNavigate({ area: 'member', page: 'projects' })}
        />
      </div>
    );
  }

  const openMethodMeta = openRound
    ? VOTING_METHOD_META[openRound.votingMethod]
    : null;
  const selectedCount = getDraftSelectedCount(draft);
  const commentCounts = getDraftCommentCounts(draft);
  const derivedState = deriveParticipationState(draft);
  const hasAnyContent = hasAnyDraftContent(draft);
  const selectionLabels = buildDraftSelectionLabels(draft, options);
  const trimmedLogoComments = getTrimmedLogoComments(draft.logoComments);
  const trimmedGeneralComment = draft.generalComment.trim();
  const showStickyActionBar = Boolean(openRound && options.length > 0);

  const currentServerStatus: ParticipationState =
    participationStatus?.status ?? 'not_participated';
  const isOwnSessionBallot = Boolean(
    participationStatus &&
      user &&
      participationStatus.sessionOwnerUid === user.uid
  );
  const isOtherSessionBallot = Boolean(
    participationStatus &&
      user &&
      participationStatus.sessionOwnerUid !== user.uid
  );
  const hasExistingBallot = Boolean(participationStatus);

  const primaryCtaLabel = (() => {
    if (hasExistingBallot) {
      return derivedState === 'comment_only'
        ? 'Gửi góp ý thay thế'
        : 'Gửi phiếu thay thế';
    }
    if (derivedState === 'comment_only') {
      return 'Gửi góp ý';
    }
    return 'Gửi phiếu';
  })();

  const stickyCountHeadline = (() => {
    if (!openRound) return '';
    const commentSuffix =
      commentCounts.totalCommentCount > 0
        ? ` · ${commentCounts.totalCommentCount} góp ý`
        : '';

    if (draft.noneSelected) {
      return `Chưa có phương án phù hợp${commentSuffix}`;
    }
    if (derivedState === 'comment_only') {
      return `Chỉ góp ý (${commentCounts.totalCommentCount} góp ý · chưa chọn logo)`;
    }
    if (openRound.votingMethod === 'top_3_ranking') {
      return selectedCount > 0
        ? `Đã xếp hạng: ${selectedCount} / 3 phương án${commentSuffix}`
        : 'Chưa chọn phương án hoặc nhập góp ý';
    }
    if (openRound.votingMethod === 'single_choice') {
      return selectedCount > 0
        ? `Đã chọn: 1 / 1 phương án${commentSuffix}`
        : 'Chưa chọn phương án hoặc nhập góp ý';
    }
    if (openRound.maxSelections !== null) {
      return selectedCount > 0
        ? `Đã chọn: ${selectedCount} / ${openRound.maxSelections} phương án${commentSuffix}`
        : 'Chưa chọn phương án hoặc nhập góp ý';
    }
    return selectedCount > 0
      ? `Đã chọn: ${selectedCount} phương án${commentSuffix}`
      : 'Chưa chọn phương án hoặc nhập góp ý';
  })();

  return (
    <div
      className={[
        'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8',
        showStickyActionBar ? 'pb-40 sm:pb-36' : '',
      ].join(' ')}
    >
      {/* Top Contextual Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate({ area: 'member', page: 'projects' })}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#73736D] hover:text-[#262626] min-h-[44px] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Danh sách dự án</span>
        </button>

        {/* Live Firestore Project Switcher Tabs */}
        <div
          role="tablist"
          aria-label="Chuyển đổi dự án"
          className="inline-flex items-center p-1 bg-[#EFECE5] rounded-lg gap-1 max-w-full overflow-x-auto"
        >
          {projects.map((item) => {
            const isActive = item.slug === project.slug;
            return (
              <button
                key={item.projectId}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() =>
                  onNavigate({
                    area: 'member',
                    page: 'gallery',
                    projectSlug: item.slug,
                  })
                }
                className={[
                  'px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[40px]',
                  isActive
                    ? 'bg-[#FFFFFF] text-[#262626]'
                    : 'text-[#73736D] hover:text-[#262626]',
                ].join(' ')}
              >
                {item.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Editorial Project Heading (Unbiased — never shows other members' votes/results) */}
      <div className="pb-5 border-b border-[#E5E2DA] space-y-2 max-w-3xl">
        <div className="text-xs sm:text-sm text-[#73736D] flex flex-wrap items-center gap-2 tabular-nums">
          <span className={openRound ? 'font-medium text-[#536B5D]' : ''}>
            {roundLoading
              ? 'Đang tìm vòng bình chọn đang mở...'
              : openRound
                ? `Đang mở: ${openRound.name}`
                : 'Chưa có vòng bình chọn đang mở'}
          </span>
          {openRound && (
            <>
              <span aria-hidden="true">·</span>
              <span>{options.length} phương án logo</span>
            </>
          )}
          {selectedMember && (
            <>
              <span aria-hidden="true">·</span>
              <span>Người tham gia: {selectedMember.displayName}</span>
            </>
          )}
          {selectedMember && openRound && !participationLoading && (
            <>
              <span aria-hidden="true">·</span>
              <span
                className={
                  currentServerStatus === 'not_participated'
                    ? 'text-[#73736D]'
                    : 'font-semibold text-[#536B5D]'
                }
              >
                Trạng thái: {PARTICIPATION_STATUS_LABELS[currentServerStatus]}
              </span>
            </>
          )}
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#262626]">
          {project.name}
        </h1>
        {project.description && (
          <p className="text-[15px] text-[#73736D] leading-relaxed">
            {project.description}
          </p>
        )}
      </div>

      {/* Prompt if member hasn't picked a name yet */}
      {!selectedMember && (
        <Card
          padding="md"
          className="bg-[#FAF9F6] border-[#C9A86A]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-sm text-[#262626] leading-relaxed">
            Vui lòng chọn tên của bạn để gửi phiếu bình chọn hoặc góp ý cho vòng
            này.
          </p>
          <Button
            variant="primary"
            size="md"
            onClick={() => onNavigate({ area: 'member', page: 'select-name' })}
          >
            Chọn tên thành viên
          </Button>
        </Card>
      )}

      {/* Confirmed Submission Success Banner (Shown ONLY after Firestore confirms commit) */}
      {confirmedBanner && (
        <Card
          padding="md"
          role="status"
          className="bg-[#EEF2EF] border-[#536B5D]/45 text-[#262626]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <CheckCircle2
                className="w-5 h-5 text-[#536B5D] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <div className="text-base font-semibold text-[#262626]">
                  {confirmedBanner.replacedExisting
                    ? 'Đã cập nhật phiếu thay thế thành công lên hệ thống'
                    : 'Đã ghi nhận phiếu của bạn thành công lên hệ thống'}
                </div>
                <p className="text-sm text-[#4A534D] leading-relaxed">
                  Trạng thái hiện tại:{' '}
                  <strong>
                    {PARTICIPATION_STATUS_LABELS[confirmedBanner.status]}
                  </strong>{' '}
                  · Xác nhận lúc{' '}
                  <span className="tabular-nums">
                    {formatTimestampLabel(confirmedBanner.submittedAtMs)}
                  </span>
                  . Bạn vẫn có thể điều chỉnh và gửi lại để cập nhật phiếu cũ
                  trước khi vòng đóng.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfirmedBanner(null)}
              className="text-xs font-medium text-[#536B5D] hover:underline shrink-0 min-h-[32px] px-1 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </Card>
      )}

      {/* Session-Aware Participation Status Notice */}
      {selectedMember && openRound && !participationLoading && isOwnSessionBallot && participationStatus && (
        <Card
          padding="sm"
          className="bg-[#FFFFFF] border-[#536B5D]/35 text-sm text-[#262626]"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck
                className="w-4 h-4 text-[#536B5D] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <div>
                  Bạn đã gửi phiếu trong phiên này · Trạng thái:{' '}
                  <strong className="text-[#536B5D]">
                    {PARTICIPATION_STATUS_LABELS[participationStatus.status]}
                  </strong>
                  {participationStatus.updatedAtMs && (
                    <span className="text-[#73736D] tabular-nums">
                      {' '}
                      ({formatTimestampLabel(participationStatus.updatedAtMs)})
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#73736D]">
                  Mọi thành viên đều có trọng số ngang nhau (1 phiếu / vòng). Nếu
                  gửi lại, hệ thống sẽ cập nhật phiếu hiện tại, không tạo phiếu
                  trùng.
                </p>
              </div>
            </div>

            {ownSubmittedBallot && (
              <button
                type="button"
                onClick={handleRestoreOwnSubmittedBallot}
                className="text-xs font-medium text-[#536B5D] hover:underline shrink-0 self-start sm:self-center cursor-pointer min-h-[36px]"
              >
                Tải lại đúng nội dung đã gửi
              </button>
            )}
          </div>
        </Card>
      )}

      {selectedMember &&
        openRound &&
        !participationLoading &&
        isOtherSessionBallot &&
        participationStatus && (
          <Card
            padding="md"
            className="bg-[#FAF3E6] border-[#C9A86A]/70 text-sm text-[#4F350B]"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="w-5 h-5 text-[#8A6220] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <div className="font-semibold text-[#262626]">
                  {selectedMember.displayName} đã có phiếu từ phiên / thiết bị
                  khác
                </div>
                <p className="text-xs sm:text-sm text-[#5C3D0E] leading-relaxed">
                  Trạng thái đã ghi nhận:{' '}
                  <strong>
                    {PARTICIPATION_STATUS_LABELS[participationStatus.status]}
                  </strong>
                  {participationStatus.updatedAtMs
                    ? ` (lúc ${formatTimestampLabel(participationStatus.updatedAtMs)})`
                    : ''}
                  . Để đảm bảo riêng tư, nội dung phiếu cũ không hiển thị trên
                  phiên này. Bạn vẫn có thể tạo lựa chọn / góp ý mới và gửi phiếu
                  thay thế trước khi vòng đóng.
                </p>
              </div>
            </div>
          </Card>
        )}

      {/* Auto-Discovered Open Voting Round Guidance Card */}
      {!roundLoading && (
        <Card padding="md" className="bg-[#FFFFFF]">
          {openRound && openMethodMeta ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#73736D]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#536B5D]">
                    <Layers className="w-4 h-4" aria-hidden="true" />
                    Vòng #{openRound.roundNumber}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#262626]">
                    {openMethodMeta.label}
                    {(openRound.votingMethod === 'multiple_choice' ||
                      openRound.votingMethod === 'multiple_with_favorite') &&
                      (openRound.maxSelections !== null
                        ? ` (tối đa ${openRound.maxSelections})`
                        : ' (không giới hạn)')}
                  </span>
                </div>
                <span
                  className={[
                    'inline-flex items-center gap-1.5 text-xs',
                    isDeadlinePassed ? 'text-[#9B3B2E] font-semibold' : '',
                  ].join(' ')}
                >
                  <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                  {isDeadlinePassed
                    ? `Đã hết hạn: ${formatDeadlineLabel(openRound.deadlineAtMs)}`
                    : `Thời hạn: ${formatDeadlineLabel(openRound.deadlineAtMs)}`}
                </span>
              </div>

              <p className="text-[15px] text-[#262626] leading-relaxed">
                {getVotingMethodInstructionLine(
                  openRound.votingMethod,
                  openRound.maxSelections
                )}
              </p>

              <p className="text-xs text-[#73736D] leading-relaxed">
                Bạn có thể góp ý riêng cho bất kỳ phương án nào (kể cả mẫu không
                chọn), viết góp ý chung, hoặc chỉ gửi góp ý khi chưa muốn chọn
                logo.
              </p>

              {openRound.instructions && (
                <p className="text-sm text-[#73736D] leading-relaxed pt-3 border-t border-[#E5E2DA] whitespace-pre-line">
                  {openRound.instructions}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-1">
              <div className="text-base font-semibold text-[#262626]">
                Dự án hiện chưa có vòng bình chọn đang mở
              </div>
              <p className="text-sm text-[#73736D] leading-relaxed">
                Trang này sẽ tự động hiển thị đúng vòng bình chọn và bộ phương
                án logo ngay khi quản trị viên mở vòng.
              </p>
            </div>
          )}
        </Card>
      )}

      {/* Deadline Passed Notice */}
      {openRound && isDeadlinePassed && (
        <Card
          padding="sm"
          role="alert"
          className="bg-[#FAF9F6] border-[#9B3B2E]/35 text-sm text-[#262626]"
        >
          <div className="flex items-start gap-2.5">
            <Lock
              className="w-4 h-4 text-[#9B3B2E] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              Vòng bình chọn này đã qua thời hạn nhận phiếu (
              {formatDeadlineLabel(openRound.deadlineAtMs)}). Hệ thống không còn
              tiếp nhận phiếu mới hoặc cập nhật phiếu cũ.
            </p>
          </div>
        </Card>
      )}

      {/* Limit / Validation Inline Warning */}
      {draftWarning && (
        <Card
          padding="sm"
          role="alert"
          className="bg-[#FAF3E6] border-[#C9A86A]/70 text-sm text-[#5C3D0E]"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="leading-relaxed">{draftWarning}</p>
            <button
              type="button"
              onClick={() => setDraftWarning(null)}
              className="text-xs font-semibold text-[#7A5214] hover:underline shrink-0 min-h-[32px] px-1 cursor-pointer"
            >
              Đã hiểu
            </button>
          </div>
        </Card>
      )}

      {optionsError && (
        <Card padding="sm" className="text-sm text-[#262626] bg-[#FAF9F6]">
          {optionsError}
        </Card>
      )}

      {/* Unified Fair Gallery Grid (Fixed Admin Order, Equal Artwork Zones) */}
      {roundLoading || optionsLoading ? (
        <GallerySkeleton count={3} />
      ) : !openRound ? (
        <EmptyState
          icon={<Images className="w-5 h-5" />}
          title="Chưa có vòng bình chọn đang mở"
          description="Khi quản trị viên thêm phương án logo và mở vòng bình chọn cho dự án này, danh sách phương án sẽ tự động xuất hiện tại đây."
        />
      ) : options.length === 0 ? (
        <EmptyState
          icon={<Images className="w-5 h-5" />}
          title="Chưa có phương án logo trong vòng này"
          description="Vòng bình chọn đang mở chưa có phương án logo nào khả dụng."
        />
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {options.map((option) => (
              <LogoOptionCard
                key={option.optionId}
                option={option}
                votingMethod={openRound.votingMethod}
                isSelected={draft.selectedOptionIds.includes(option.optionId)}
                isFavorite={draft.favoriteOptionId === option.optionId}
                rankIndex={getOptionRankIndex(draft, option.optionId)}
                commentValue={draft.logoComments[option.optionId] ?? ''}
                disabled={isDeadlinePassed || isSubmitting}
                onToggleSelect={handleToggleSelect}
                onToggleFavorite={handleToggleFavorite}
                onSetRank={handleSetRank}
                onChangeComment={handleChangeLogoComment}
                onOpenFullScreen={(opt, imageIndex) =>
                  setViewerState({ optionId: opt.optionId, imageIndex })
                }
              />
            ))}
          </div>

          {/* Dedicated Mutually-Exclusive Option: "Chưa có phương án phù hợp" */}
          <div className="space-y-6 pt-2">
            <Card
              padding="md"
              className={[
                'transition-colors',
                draft.noneSelected
                  ? 'border-[#536B5D] ring-2 ring-[#536B5D]/20 bg-[#FAF9F6]'
                  : 'bg-[#FFFFFF]',
              ].join(' ')}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-base font-semibold text-[#262626]">
                    Chưa có phương án phù hợp
                  </div>
                  <p className="text-sm text-[#73736D] leading-relaxed">
                    Nếu bạn cảm thấy các mẫu trên đều chưa đạt yêu cầu, hãy chọn
                    mục này. Mọi lựa chọn logo ở trên sẽ tự động được bỏ chọn
                    (góp ý của bạn vẫn được giữ nguyên).
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isDeadlinePassed || isSubmitting}
                  onClick={handleToggleNoneSuitable}
                  aria-pressed={draft.noneSelected}
                  className={[
                    'min-h-[48px] px-5 rounded-lg text-[15px] font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors border disabled:opacity-50 disabled:cursor-not-allowed',
                    draft.noneSelected
                      ? 'bg-[#536B5D] text-[#FFFFFF] border-[#536B5D] hover:bg-[#44594D]'
                      : 'bg-[#FAF9F6] text-[#262626] border-[#D5D1C7] hover:border-[#536B5D]',
                  ].join(' ')}
                >
                  {draft.noneSelected ? (
                    <Check className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <Slash className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {draft.noneSelected
                      ? 'Đã chọn: Chưa có phương án phù hợp'
                      : 'Chưa có phương án phù hợp'}
                  </span>
                </button>
              </div>
            </Card>

            {/* General Round Comment Card (Optional — allows comment-only submission) */}
            <Card padding="md" className="bg-[#FFFFFF] space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="round-general-comment"
                  className="text-base font-semibold text-[#262626] inline-flex items-center gap-2"
                >
                  <MessageSquare
                    className="w-4 h-4 text-[#536B5D]"
                    aria-hidden="true"
                  />
                  <span>Góp ý chung cho vòng bình chọn (không bắt buộc)</span>
                </label>
                <p className="text-sm text-[#73736D] leading-relaxed">
                  Ghi chú định hướng chung, đề xuất chỉnh sửa hoặc cảm nhận tổng
                  thể. Bạn cũng có thể chỉ nhập góp ý (riêng từng logo hoặc góp
                  ý chung) và gửi mà không cần chọn phương án nào.
                </p>
              </div>

              <textarea
                id="round-general-comment"
                rows={4}
                disabled={isDeadlinePassed || isSubmitting}
                maxLength={GENERAL_COMMENT_MAX}
                value={draft.generalComment}
                onChange={(event) =>
                  handleChangeGeneralComment(event.target.value)
                }
                placeholder="Ví dụ: Tổng thể nhóm mẫu này khá hiện đại, nên ưu tiên bố cục rõ nét khi thu nhỏ làm biểu tượng..."
                className="w-full rounded-lg bg-[#FAF9F6] border border-[#E5E2DA] px-4 py-3 text-[15px] text-[#262626] placeholder:text-[#9A9890] leading-relaxed focus:bg-[#FFFFFF] focus:border-[#536B5D] focus:outline-none focus:ring-2 focus:ring-[#536B5D]/15 disabled:opacity-60 resize-y"
              />

              <div className="flex items-center justify-between text-xs text-[#73736D] tabular-nums">
                <span>
                  {draft.generalComment.length} / {GENERAL_COMMENT_MAX} ký tự
                </span>
                {draft.generalComment.length > 0 &&
                  !isDeadlinePassed &&
                  !isSubmitting && (
                    <button
                      type="button"
                      onClick={() => handleChangeGeneralComment('')}
                      className="text-xs font-medium text-[#73736D] hover:text-[#262626] hover:underline cursor-pointer min-h-[28px] px-1"
                    >
                      Xóa góp ý chung
                    </button>
                  )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Fixed Bottom Action Bar (Always accessible in mobile thumb zone) */}
      {showStickyActionBar && openRound && (
        <div
          role="region"
          aria-label="Thanh tóm tắt và gửi phiếu bình chọn"
          className="fixed bottom-0 left-0 right-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-md border-t border-[#E5E2DA]"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm sm:text-[15px] font-semibold text-[#262626] tabular-nums truncate">
                {stickyCountHeadline}
              </div>
              <div className="text-xs text-[#73736D] truncate">
                {selectionLabels.length > 0
                  ? `${selectionLabels.join(' · ')}${hasExistingBallot ? ' · Sẽ thay thế phiếu cũ khi gửi' : ''}`
                  : derivedState === 'comment_only'
                    ? `Trạng thái khi gửi: Chỉ góp ý${hasExistingBallot ? ' · Sẽ thay thế phiếu cũ' : ''}`
                    : 'Chọn phương án hoặc nhập góp ý · Tự động giữ bản nháp trên thiết bị'}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {hasAnyContent && !isDeadlinePassed && (
                <Button
                  variant="ghost"
                  size="md"
                  disabled={isSubmitting}
                  leftIcon={<RotateCcw className="w-4 h-4" />}
                  onClick={handleResetDraft}
                >
                  Xóa nháp
                </Button>
              )}
              <Button
                variant="primary"
                size="md"
                leftIcon={<Send className="w-4 h-4" />}
                disabled={
                  !hasAnyContent ||
                  !selectedMember ||
                  isDeadlinePassed ||
                  isSubmitting
                }
                onClick={() => {
                  setSubmitError(null);
                  setIsSubmitModalOpen(true);
                }}
              >
                {primaryCtaLabel}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Image Viewer */}
      {openRound && (
        <FullScreenImageViewer
          option={viewingOption}
          initialImageIndex={viewerState?.imageIndex ?? 0}
          votingMethod={openRound.votingMethod}
          isSelected={
            viewingOption
              ? draft.selectedOptionIds.includes(viewingOption.optionId)
              : false
          }
          isFavorite={
            viewingOption
              ? draft.favoriteOptionId === viewingOption.optionId
              : false
          }
          rankIndex={
            viewingOption
              ? getOptionRankIndex(draft, viewingOption.optionId)
              : null
          }
          onClose={() => setViewerState(null)}
          onToggleSelect={handleToggleSelect}
          onToggleFavorite={handleToggleFavorite}
          onSetRank={handleSetRank}
        />
      )}

      {/* Ballot Confirmation & Overwrite Warning Modal */}
      <Modal
        isOpen={isSubmitModalOpen}
        onClose={() => {
          if (!isSubmitting) {
            setIsSubmitModalOpen(false);
            setSubmitError(null);
          }
        }}
        title={
          hasExistingBallot
            ? 'Xác nhận gửi phiếu thay thế'
            : derivedState === 'comment_only'
              ? 'Xác nhận gửi góp ý'
              : 'Xác nhận gửi phiếu bình chọn'
        }
        subtitle={
          openRound
            ? `${project.name} · ${openRound.name}${selectedMember ? ` · ${selectedMember.displayName}` : ''}`
            : project.name
        }
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              disabled={isSubmitting}
              onClick={() => {
                setIsSubmitModalOpen(false);
                setSubmitError(null);
              }}
            >
              Quay lại chỉnh sửa
            </Button>
            <Button
              variant="primary"
              size="md"
              isLoading={isSubmitting}
              leftIcon={<Send className="w-4 h-4" />}
              onClick={() => void handleConfirmSubmitBallot()}
            >
              {hasExistingBallot
                ? 'Xác nhận ghi đè phiếu'
                : derivedState === 'comment_only'
                  ? 'Xác nhận gửi góp ý'
                  : 'Xác nhận gửi phiếu'}
            </Button>
          </>
        }
      >
        {openRound && selectedMember && (
          <div className="space-y-4">
            {/* Prominent Overwrite Warning when a ballot already exists (same OR different session) */}
            {hasExistingBallot && participationStatus && (
              <div
                role="alert"
                className="rounded-xl border border-[#C9A86A] bg-[#FAF3E6] p-4 space-y-1.5"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-[#5C3D0E]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Cảnh báo ghi đè phiếu đã tồn tại</span>
                </div>
                <p className="text-xs text-[#5C3D0E] leading-relaxed">
                  Tên <strong>{selectedMember.displayName}</strong> đã có phiếu
                  trong vòng này (Trạng thái hiện tại:{' '}
                  <strong>
                    {PARTICIPATION_STATUS_LABELS[participationStatus.status]}
                  </strong>
                  ). Khi xác nhận, toàn bộ lựa chọn và góp ý bên dưới sẽ{' '}
                  <strong>thay thế hoàn toàn phiếu cũ</strong> — hệ thống luôn
                  chỉ giữ duy nhất 1 phiếu cho mỗi thành viên trong mỗi vòng.
                </p>
              </div>
            )}

            {/* Resulting Participation Status */}
            <div className="rounded-lg bg-[#FAF9F6] border border-[#E5E2DA] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <span className="text-[#73736D]">Trạng thái sau khi gửi</span>
              <span className="font-semibold text-[#536B5D]">
                {PARTICIPATION_STATUS_LABELS[derivedState]}
              </span>
            </div>

            {/* Selections Preview */}
            {derivedState === 'none_suitable' ? (
              <div className="rounded-xl border border-[#E5E2DA] bg-[#FAF9F6] p-4 space-y-1">
                <div className="text-sm font-semibold text-[#262626]">
                  Chưa có phương án phù hợp
                </div>
                <p className="text-xs text-[#73736D] leading-relaxed">
                  Bạn xác nhận chưa có mẫu logo nào trong vòng này đạt yêu cầu.
                </p>
              </div>
            ) : derivedState === 'comment_only' ? (
              <div className="rounded-xl border border-[#E5E2DA] bg-[#FAF9F6] p-4 space-y-1">
                <div className="text-sm font-semibold text-[#262626]">
                  Chỉ gửi góp ý (chưa chọn logo)
                </div>
                <p className="text-xs text-[#73736D] leading-relaxed">
                  Phiếu sẽ được ghi nhận ở trạng thái <strong>Chỉ góp ý</strong>.
                  Bạn vẫn có thể quay lại chọn logo và cập nhật phiếu trước khi
                  vòng đóng.
                </p>
              </div>
            ) : openRound.votingMethod === 'top_3_ranking' ? (
              <div className="space-y-2.5">
                {draft.top3Rankings.map((optId, idx) => {
                  const opt = optId ? optionById.get(optId) : null;
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#E5E2DA] bg-[#FFFFFF] p-3 flex items-center gap-3"
                    >
                      <div className="w-20 shrink-0">
                        <div className="text-sm font-semibold text-[#536B5D]">
                          Hạng {idx + 1}
                        </div>
                        <div className="text-xs text-[#73736D] tabular-nums">
                          {TOP3_POINTS[idx]} điểm
                        </div>
                      </div>
                      {opt ? (
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-12 h-10 rounded border border-[#E5E2DA] bg-[#FAF9F6] p-1 flex items-center justify-center shrink-0">
                            <img
                              src={getCloudinaryThumbnailUrl(
                                opt.coverImageUrl,
                                160
                              )}
                              alt={`Phương án ${opt.code}`}
                              className="max-w-full max-h-full object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#262626]">
                              Phương án {opt.code}
                            </div>
                            {opt.conceptName && (
                              <div className="text-xs text-[#73736D] truncate">
                                {opt.conceptName}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-[#9A9890]">
                          Chưa xếp hạng (không bắt buộc)
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2.5">
                {draft.selectedOptionIds.map((optId) => {
                  const opt = optionById.get(optId);
                  if (!opt) return null;
                  const isFav =
                    openRound.votingMethod === 'multiple_with_favorite' &&
                    draft.favoriteOptionId === optId;
                  return (
                    <div
                      key={optId}
                      className="rounded-xl border border-[#E5E2DA] bg-[#FFFFFF] p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-10 rounded border border-[#E5E2DA] bg-[#FAF9F6] p-1 flex items-center justify-center shrink-0">
                          <img
                            src={getCloudinaryThumbnailUrl(
                              opt.coverImageUrl,
                              160
                            )}
                            alt={`Phương án ${opt.code}`}
                            className="max-w-full max-h-full object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#262626]">
                            Phương án {opt.code}
                          </div>
                          {opt.conceptName && (
                            <div className="text-xs text-[#73736D] truncate">
                              {opt.conceptName}
                            </div>
                          )}
                        </div>
                      </div>

                      {isFav && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#7A5214] shrink-0">
                          <Star className="w-3.5 h-3.5" fill="currentColor" />
                          Ưu tiên nhất
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Per-Logo Comments Summary */}
            {Object.keys(trimmedLogoComments).length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#E5E2DA]">
                <div className="text-xs font-semibold text-[#262626]">
                  Góp ý riêng từng phương án (
                  {Object.keys(trimmedLogoComments).length})
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {Object.entries(trimmedLogoComments).map(([optId, text]) => {
                    const opt = optionById.get(optId);
                    const wasPicked =
                      openRound.votingMethod === 'top_3_ranking'
                        ? draft.top3Rankings.includes(optId)
                        : draft.selectedOptionIds.includes(optId);
                    return (
                      <div
                        key={optId}
                        className="rounded-lg bg-[#FAF9F6] border border-[#E5E2DA] px-3.5 py-2.5 space-y-1"
                      >
                        <div className="text-xs font-semibold text-[#536B5D]">
                          Phương án {opt?.code ?? optId}
                          {!wasPicked && (
                            <span className="font-normal text-[#73736D]">
                              {' '}
                              · không nằm trong lựa chọn
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#262626] whitespace-pre-line leading-relaxed">
                          {text}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* General Comment Summary */}
            {trimmedGeneralComment && (
              <div className="space-y-1.5 pt-2 border-t border-[#E5E2DA]">
                <div className="text-xs font-semibold text-[#262626]">
                  Góp ý chung cho vòng này
                </div>
                <p className="rounded-lg bg-[#FAF9F6] border border-[#E5E2DA] px-3.5 py-2.5 text-xs text-[#262626] whitespace-pre-line leading-relaxed">
                  {trimmedGeneralComment}
                </p>
              </div>
            )}

            {/* Real Firestore Error Alert (Draft stays intact!) */}
            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-[#9B3B2E]/40 bg-[#FDF5F4] px-3.5 py-3 text-xs text-[#7F291E] leading-relaxed"
              >
                {submitError}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
