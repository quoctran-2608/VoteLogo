import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Images,
  Lock,
  RotateCcw,
  Send,
  Slash,
  Star,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { getCloudinaryThumbnailUrl } from '../../services/cloudinaryService';
import {
  fetchOwnBallotForSession,
  submitBallotAtomically,
  subscribeMemberParticipationStatus,
  subscribeProjectActiveRound,
  subscribeRoundActiveOptions,
} from '../../services/firestoreService';
import type {
  AppRoute,
  BallotRecord,
  LogoOptionRecord,
  ParticipationState,
  ParticipationStatusRecord,
  SubmittedParticipationState,
  VotingMethod,
  VotingRoundRecord,
} from '../../types';
import {
  formatDeadlineLabel,
  GENERAL_COMMENT_MAX,
  PARTICIPATION_STATUS_LABELS,
} from '../../utils/validation';
import {
  applySetGeneralComment,
  applySetLogoComment,
  applySetTop3Rank,
  applyToggleFavoriteOption,
  applyToggleNoneSuitable,
  applyToggleOptionSelection,
  clearVotingDraft,
  createEmptyVotingDraft,
  deriveParticipationState,
  getDraftCommentCounts,
  getDraftSelectedCount,
  getOptionRankIndex,
  getTrimmedLogoComments,
  hasAnyDraftContent,
  hydrateDraftFromBallot,
  loadVotingDraft,
  reconcileDraftWithRound,
  saveVotingDraft,
  TOP3_POINTS,
  type Top3RankIndex,
  type VotingDraftState,
} from '../../utils/votingDraft';
import {
  hasNewRoundContentSinceLastVote,
  hasOptionNewImages,
  isNewlyAddedOptionSinceVote,
} from '../../utils/optionSelectiveLock';
import { hasVotingMethodExpandedSinceLastVote } from '../../utils/votingMethodUpgrade';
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

function getConciseMethodHint(
  method: VotingMethod,
  maxSelections: number | null
): string {
  switch (method) {
    case 'single_choice':
      return 'Chọn 1 logo';
    case 'multiple_choice':
      return maxSelections !== null
        ? `Chọn tối đa ${maxSelections} logo`
        : 'Chọn nhiều logo';
    case 'top_3_ranking':
      return 'Xếp hạng Top 3';
    case 'multiple_with_favorite':
      return maxSelections !== null
        ? `Chọn tối đa ${maxSelections} logo · 1 ưu tiên nhất`
        : 'Chọn nhiều logo · 1 ưu tiên nhất';
  }
}

export function LogoGalleryPage({
  projectSlug,
  onNavigate,
}: LogoGalleryPageProps) {
  const {
    authReady,
    user,
    members,
    selectedMember,
    selectMember,
    ownMemberRequest,
    projects,
    projectsLoading,
  } = useFirebase();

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
    replacedExisting: boolean;
  } | null>(null);
  const [liveMethodChangedNotice, setLiveMethodChangedNotice] = useState<
    string | null
  >(null);
  const prevRoundConfigRef = useRef<{
    roundId: string;
    votingMethod: VotingMethod;
    maxSelections: number | null;
  } | null>(null);

  // Clock tick for client-side deadline feedback (server enforces request.time <= deadlineAt)
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Full-screen viewer state
  const [viewerState, setViewerState] = useState<{
    optionId: string;
    imageIndex: number;
  } | null>(null);

  const activeMemberId = selectedMember?.memberId ?? '';
  const isGuestReadOnly = !selectedMember;
  const isExhibitionMode = openRound?.status === 'gallery';
  const isVotingOpen = openRound?.status === 'open';
  const canVoteNow = isVotingOpen && !isGuestReadOnly;
  const effectiveExhibitionMode = isExhibitionMode || isGuestReadOnly;

  const approvedMemberForRequest = useMemo(() => {
    if (!isGuestReadOnly || ownMemberRequest?.status !== 'approved') {
      return null;
    }
    if (ownMemberRequest.approvedMemberId) {
      const byId = members.find(
        (m) => m.memberId === ownMemberRequest.approvedMemberId
      );
      if (byId) return byId;
    }
    return (
      members.find(
        (m) =>
          m.displayName.toLowerCase() ===
          ownMemberRequest.requestedName.toLowerCase()
      ) ?? null
    );
  }, [isGuestReadOnly, ownMemberRequest, members]);

  // Keep client-side deadline indicator fresh (voting mode only)
  useEffect(() => {
    if (!isVotingOpen || !openRound?.deadlineAtMs) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, [isVotingOpen, openRound?.deadlineAtMs]);

  // Auto-discover the active round for the selected project ('open' prioritized over 'gallery')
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

    const unsubscribeRound = subscribeProjectActiveRound(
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
  const activeRoundId = openRound?.roundId ?? '';
  useEffect(() => {
    if (!authReady || !user || !project || !activeRoundId) {
      setOptions([]);
      setOptionsLoading(false);
      setViewerState(null);
      return;
    }

    setOptionsLoading(true);
    setOptionsError(null);

    const unsubscribe = subscribeRoundActiveOptions(
      project.projectId,
      activeRoundId,
      (items) => {
        setOptions(items.filter((item) => item.images.length > 0));
        setOptionsLoading(false);
      },
      () => {
        setOptionsError('Không thể tải danh sách phương án. Vui lòng thử lại.');
        setOptionsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, project, activeRoundId]);

  // Subscribe to separated participationStatus/{memberId} ONLY when round is open for voting
  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !project ||
      !openRound ||
      !isVotingOpen ||
      !activeMemberId
    ) {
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
  }, [
    authReady,
    user,
    project,
    openRound?.roundId,
    isVotingOpen,
    activeMemberId,
  ]);

  // Same-session read-back ONLY when round is open for voting & sessionOwnerUid === user.uid
  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !project ||
      !openRound ||
      !isVotingOpen ||
      !activeMemberId
    ) {
      return;
    }

    if (
      !participationStatus ||
      participationStatus.sessionOwnerUid !== user.uid
    ) {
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
            const hydrated = hydrateDraftFromBallot(
              ballot,
              openRound.votingMethod
            );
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
    isVotingOpen,
    activeMemberId,
    participationStatus,
  ]);

  // Detect live mid-session method or limit expansion while member is viewing/voting
  useEffect(() => {
    if (!openRound || !isVotingOpen) {
      prevRoundConfigRef.current = null;
      setLiveMethodChangedNotice(null);
      return;
    }
    const prev = prevRoundConfigRef.current;
    if (
      prev &&
      prev.roundId === openRound.roundId &&
      (prev.votingMethod !== openRound.votingMethod ||
        prev.maxSelections !== openRound.maxSelections)
    ) {
      setIsSubmitModalOpen(false);
      setSubmitError(null);
      setLiveMethodChangedNotice(
        'Phương thức bình chọn vừa được mở rộng. Bản nháp lựa chọn và góp ý của quý vị vẫn được giữ nguyên — vui lòng xem lại trước khi gửi.'
      );
    }
    prevRoundConfigRef.current = {
      roundId: openRound.roundId,
      votingMethod: openRound.votingMethod,
      maxSelections: openRound.maxSelections,
    };
  }, [
    openRound?.roundId,
    openRound?.votingMethod,
    openRound?.maxSelections,
    isVotingOpen,
  ]);

  // Load saved local draft whenever memberId or open voting round ID changes
  // (Live votingMethod/maxSelections upgrades are reconciled in-place below without wiping drafts)
  useEffect(() => {
    if (!openRound || !isVotingOpen || !activeMemberId) {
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
  }, [activeMemberId, openRound?.roundId, isVotingOpen]);

  // Reconcile draft against live active options & round settings (voting mode only)
  useEffect(() => {
    if (!openRound || !isVotingOpen || !activeMemberId || optionsLoading) return;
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
    if (!canVoteNow) return false;
    if (!activeMemberId) {
      setDraftWarning('Vui lòng chọn tên trước khi bình chọn.');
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
    if (!openRound || !isVotingOpen || !activeMemberId) return;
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
    if (!isVotingOpen || !ownSubmittedBallot || !openRound) return;
    const hydrated = hydrateDraftFromBallot(
      ownSubmittedBallot,
      openRound.votingMethod
    );
    commitDraftUpdate(hydrated);
  };

  const handleReviewChoices = () => {
    if (
      isVotingOpen &&
      ownSubmittedBallot &&
      openRound &&
      !hasAnyDraftContent(draft)
    ) {
      const hydrated = hydrateDraftFromBallot(
        ownSubmittedBallot,
        openRound.votingMethod
      );
      commitDraftUpdate(hydrated);
    }
    const gridEl = document.getElementById('voting-options-grid');
    if (gridEl) {
      gridEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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
    isVotingOpen && openRound?.deadlineAtMs && nowMs > openRound.deadlineAtMs
  );

  const handleConfirmSubmitBallot = async () => {
    if (!project || !openRound || !isVotingOpen || !selectedMember || !user) {
      return;
    }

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
        setSubmitError(result.error);
        return;
      }

      setIsSubmitModalOpen(false);
      setConfirmedBanner({
        status: result.participationState,
        replacedExisting: hadExisting,
      });
      setDraftWarning(null);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : 'unknown';
      const message = err instanceof Error ? err.message : String(err);
      console.error('[VoteLogo] Unexpected ballot submit error', {
        code,
        message,
      });
      setSubmitError(
        'Chưa thể lưu phiếu lúc này. Bản nháp của bạn vẫn được giữ nguyên — vui lòng thử lại.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (projectsLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <GallerySkeleton count={3} />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <EmptyState
          icon={<Images className="w-5 h-5" />}
          title="Không tìm thấy dự án"
          description="Quay lại danh sách dự án."
          actionLabel="Về dự án"
          onAction={() => onNavigate({ area: 'member', page: 'projects' })}
        />
      </div>
    );
  }

  const selectedCount = getDraftSelectedCount(draft);
  const commentCounts = getDraftCommentCounts(draft);
  const derivedState = deriveParticipationState(draft);
  const hasAnyContent = hasAnyDraftContent(draft);
  const trimmedLogoComments = getTrimmedLogoComments(draft.logoComments);
  const trimmedGeneralComment = draft.generalComment.trim();
  const showStickyActionBar = Boolean(canVoteNow && options.length > 0);

  const currentServerStatus: ParticipationState =
    participationStatus?.status ?? 'not_participated';
  const isOtherSessionBallot = Boolean(
    participationStatus &&
      user &&
      participationStatus.sessionOwnerUid !== user.uid
  );
  const hasExistingBallot = Boolean(participationStatus);
  const voterUpdatedAtMs = participationStatus?.updatedAtMs ?? null;
  const showMethodExpandedNotice = Boolean(
    canVoteNow &&
      openRound &&
      !participationLoading &&
      hasExistingBallot &&
      hasVotingMethodExpandedSinceLastVote(openRound, voterUpdatedAtMs)
  );
  const showNewContentNotice = Boolean(
    canVoteNow &&
      !participationLoading &&
      hasNewRoundContentSinceLastVote(openRound, options, voterUpdatedAtMs)
  );

  const primaryCtaLabel = (() => {
    if (hasExistingBallot) return 'Cập nhật phiếu';
    if (derivedState === 'comment_only') return 'Gửi góp ý';
    return 'Gửi phiếu';
  })();

  const stickySummaryText = (() => {
    if (!openRound) return '';
    const commentSuffix =
      commentCounts.totalCommentCount > 0
        ? ` · ${commentCounts.totalCommentCount} góp ý`
        : '';

    if (draft.noneSelected) {
      return `Chưa có PA phù hợp${commentSuffix}`;
    }
    if (derivedState === 'comment_only') {
      return `${commentCounts.totalCommentCount} góp ý`;
    }
    if (openRound.votingMethod === 'top_3_ranking') {
      return selectedCount > 0
        ? `Xếp hạng ${selectedCount}/3${commentSuffix}`
        : 'Chưa chọn logo';
    }
    if (openRound.votingMethod === 'single_choice') {
      return selectedCount > 0
        ? `Đã chọn 1/1${commentSuffix}`
        : 'Chưa chọn logo';
    }
    if (openRound.maxSelections !== null) {
      return selectedCount > 0
        ? `Đã chọn ${selectedCount}/${openRound.maxSelections}${commentSuffix}`
        : 'Chưa chọn logo';
    }
    return selectedCount > 0
      ? `Đã chọn ${selectedCount}${commentSuffix}`
      : 'Chưa chọn logo';
  })();

  return (
    <div
      className={[
        'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6',
        showStickyActionBar ? 'pb-28' : '',
      ].join(' ')}
    >
      {/* Clean Project & Round Heading */}
      <div className="pb-5 border-b border-[#E2DDD0] space-y-2">
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
          {project.name}
        </h1>

        {!roundLoading && openRound && (
          <div className="text-sm text-[#5F665D] flex flex-wrap items-center gap-x-2.5 gap-y-1.5 tabular-nums">
            <span className="font-medium text-[#232924]">{openRound.name}</span>
            {isExhibitionMode ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#F3EFE4] border border-[#DDD4BF] text-[#6E4F1D] font-medium text-xs">
                  Thưởng lãm
                </span>
                {options.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{options.length} phương án</span>
                  </>
                )}
              </>
            ) : (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {getConciseMethodHint(
                    openRound.votingMethod,
                    openRound.maxSelections
                  )}
                </span>
                {openRound.deadlineAtMs && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={[
                        'inline-flex items-center gap-1',
                        isDeadlinePassed ? 'text-[#A63429] font-medium' : '',
                      ].join(' ')}
                    >
                      <CalendarClock
                        className="w-3.5 h-3.5"
                        aria-hidden="true"
                      />
                      {isDeadlinePassed
                        ? 'Đã hết hạn'
                        : `Hạn: ${formatDeadlineLabel(openRound.deadlineAtMs)}`}
                    </span>
                  </>
                )}
                {selectedMember && !participationLoading && hasExistingBallot && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#2E6B55]">
                      {PARTICIPATION_STATUS_LABELS[currentServerStatus]}
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {isExhibitionMode && (
          <p className="text-[15px] text-[#4E564D] leading-relaxed pt-1 max-w-2xl">
            Mời quý vị xem các phương án thiết kế. Chức năng bình chọn sẽ mở sau.
          </p>
        )}

        {isVotingOpen && isGuestReadOnly && (
          <div className="pt-2">
            {approvedMemberForRequest ? (
              <div className="rounded-xl border border-[#B3DBC7] bg-[#EAF5EF]/95 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm text-[#174E39]">
                <span>
                  Tên <strong>{approvedMemberForRequest.displayName}</strong> đã
                  được duyệt.
                </span>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => selectMember(approvedMemberForRequest)}
                >
                  Bắt đầu bình chọn
                </Button>
              </div>
            ) : ownMemberRequest?.status === 'pending' ? (
              <div className="rounded-xl border border-[#E8CFA1] bg-[#FBF3E4]/95 px-4 py-2.5 text-sm text-[#633F0D]">
                Yêu cầu thêm tên{' '}
                <strong>“{ownMemberRequest.requestedName}”</strong> đang chờ
                duyệt. Bạn vẫn có thể xem toàn bộ phương án logo.
              </div>
            ) : (
              <div className="rounded-xl border border-[#E2DDD0] bg-[#F7F5EE] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm text-[#4E564D]">
                <span>
                  Bạn đang xem ở chế độ thưởng lãm. Chọn tên để bình chọn và góp
                  ý.
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    onNavigate({ area: 'member', page: 'select-name' })
                  }
                >
                  Chọn tên để bình chọn
                </Button>
              </div>
            )}
          </div>
        )}

        {openRound?.instructions && (
          <p className="text-sm text-[#5F665D] leading-relaxed pt-1 whitespace-pre-line max-w-3xl">
            {openRound.instructions}
          </p>
        )}

        {canVoteNow && ownSubmittedBallot && !isDeadlinePassed && (
          <div className="pt-1">
            <button
              type="button"
              onClick={handleRestoreOwnSubmittedBallot}
              className="text-xs font-medium text-[#2E6B55] hover:underline cursor-pointer"
            >
              Khôi phục phiếu đã gửi
            </button>
          </div>
        )}
      </div>

      {/* Confirmed Submission Notice (Voting mode only) */}
      {canVoteNow && confirmedBanner && (
        <div
          role="status"
          className="rounded-2xl border border-[#B3DBC7] bg-[#EAF5EF]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#174E39] shadow-[0_8px_24px_-14px_rgba(31,110,80,0.22)]"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2
              className="w-4 h-4 text-[#1F6E50] shrink-0"
              aria-hidden="true"
            />
            <span>
              {confirmedBanner.replacedExisting
                ? 'Đã cập nhật phiếu.'
                : 'Đã gửi phiếu.'}{' '}
              ({PARTICIPATION_STATUS_LABELS[confirmedBanner.status]})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmedBanner(null)}
            className="text-xs font-medium text-[#1F6E50] hover:underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Privacy & Overwrite Warning (Different Device/Session — Voting mode only) */}
      {isVotingOpen &&
        selectedMember &&
        openRound &&
        !participationLoading &&
        isOtherSessionBallot &&
        participationStatus && (
          <div
            role="alert"
            className="rounded-2xl border border-[#E8CFA1] bg-[#FBF3E4]/95 backdrop-blur-md px-4 py-3 flex items-start gap-2.5 text-sm text-[#633F0D]"
          >
            <AlertTriangle
              className="w-4 h-4 text-[#8F5D14] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              <strong>{selectedMember.displayName}</strong> đã có phiếu từ thiết
              bị khác. Nội dung cũ được giữ riêng tư; gửi mới sẽ thay thế phiếu
              cũ.
            </p>
          </div>
        )}

      {/* Non-blocking Notice for Prior Voters When Voting Method Was Expanded */}
      {showMethodExpandedNotice && openRound && (
        <div
          role="status"
          className="rounded-2xl border border-[#B3DBC7] bg-[#EAF5EF]/95 backdrop-blur-md px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-[#174E39]"
        >
          <div className="flex items-start gap-2.5">
            <Star
              className="w-4 h-4 text-[#1F6E50] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              {openRound.votingMethod === 'multiple_with_favorite'
                ? 'Phương thức bình chọn đã được mở rộng. Quý vị có thể chọn nhiều phương án logo và đánh dấu một phương án ưu tiên nhất. Phiếu trước đó vẫn được giữ nguyên.'
                : 'Phương thức bình chọn đã được mở rộng. Quý vị có thể chọn nhiều phương án logo phù hợp. Phiếu trước đó vẫn được giữ nguyên.'}
            </p>
          </div>
          {!isDeadlinePassed && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="shrink-0 self-start sm:self-center"
              onClick={handleReviewChoices}
            >
              Xem lại lựa chọn
            </Button>
          )}
        </div>
      )}

      {/* Live Mid-Session Method Change Notice */}
      {canVoteNow && liveMethodChangedNotice && (
        <div
          role="status"
          className="rounded-2xl border border-[#B3DBC7] bg-[#EAF5EF]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#174E39]"
        >
          <span className="leading-relaxed">{liveMethodChangedNotice}</span>
          <button
            type="button"
            onClick={() => setLiveMethodChangedNotice(null)}
            className="text-xs font-semibold text-[#1F6E50] hover:underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Non-blocking Notice for Prior Voters When New Options or Supplemental Images Were Added */}
      {showNewContentNotice && (
        <div
          role="status"
          className="rounded-2xl border border-[#E8CFA1] bg-[#FBF3E4]/95 backdrop-blur-md px-4 py-3 flex items-start gap-2.5 text-sm text-[#633F0D]"
        >
          <Images
            className="w-4 h-4 text-[#8F5D14] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            Vòng bình chọn có nội dung mới. Phiếu của quý vị vẫn được giữ nguyên
            và có thể chỉnh sửa nếu muốn.
          </p>
        </div>
      )}

      {/* Deadline Passed Warning (Voting mode only) */}
      {isVotingOpen && openRound && isDeadlinePassed && (
        <div
          role="alert"
          className="rounded-2xl border border-[#F0C6C2] bg-[#FDF2F1]/95 backdrop-blur-md px-4 py-3 flex items-center gap-2.5 text-sm text-[#7F241C]"
        >
          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Đã hết hạn bình chọn ({formatDeadlineLabel(openRound.deadlineAtMs)}
            ).
          </span>
        </div>
      )}

      {/* Selection Limit / Inline Warning (Voting mode only) */}
      {isVotingOpen && draftWarning && (
        <div
          role="alert"
          className="rounded-2xl border border-[#E8CFA1] bg-[#FBF3E4]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#633F0D]"
        >
          <span>{draftWarning}</span>
          <button
            type="button"
            onClick={() => setDraftWarning(null)}
            className="text-xs font-semibold text-[#6E460E] hover:underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {optionsError && (
        <div
          role="alert"
          className="rounded-2xl border border-[#F0C6C2] bg-[#FDF2F1]/95 backdrop-blur-md px-4 py-3 text-sm text-[#7F241C]"
        >
          {optionsError}
        </div>
      )}

      {/* Gallery Grid */}
      {roundLoading || optionsLoading ? (
        <GallerySkeleton count={3} />
      ) : !openRound ? (
        <EmptyState
          icon={<Images className="w-5 h-5" />}
          title="Chưa mở thưởng lãm hoặc bình chọn"
          description="Dự án này hiện chưa có vòng thưởng lãm hay bình chọn đang mở."
          actionLabel="Xem kết quả"
          onAction={() =>
            onNavigate({
              area: 'member',
              page: 'results',
              projectSlug: project.slug,
            })
          }
        />
      ) : options.length === 0 ? (
        <EmptyState
          icon={<Images className="w-5 h-5" />}
          title="Chưa có phương án"
          description="Vòng này chưa có phương án logo nào."
        />
      ) : (
        <div className="space-y-6">
          <div
            id="voting-options-grid"
            className={
              effectiveExhibitionMode
                ? 'grid grid-cols-1 md:grid-cols-2 gap-7 sm:gap-8'
                : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6'
            }
          >
            {options.map((option, optionIndex) => (
              <LogoOptionCard
                key={option.optionId}
                option={option}
                votingMethod={openRound.votingMethod}
                priority={optionIndex < (effectiveExhibitionMode ? 2 : 3)}
                isSelected={
                  canVoteNow &&
                  draft.selectedOptionIds.includes(option.optionId)
                }
                isFavorite={
                  canVoteNow && draft.favoriteOptionId === option.optionId
                }
                rankIndex={
                  canVoteNow ? getOptionRankIndex(draft, option.optionId) : null
                }
                commentValue={
                  canVoteNow ? draft.logoComments[option.optionId] ?? '' : ''
                }
                disabled={isDeadlinePassed || isSubmitting}
                exhibitionMode={effectiveExhibitionMode}
                isNewOption={isNewlyAddedOptionSinceVote(
                  option,
                  canVoteNow ? voterUpdatedAtMs : null
                )}
                hasNewImages={hasOptionNewImages(
                  option,
                  canVoteNow ? voterUpdatedAtMs : null
                )}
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

          {canVoteNow && (
            <>
              {/* Mutually-Exclusive "Chưa có phương án phù hợp" Toggle */}
              <button
                type="button"
                disabled={isDeadlinePassed || isSubmitting}
                onClick={handleToggleNoneSuitable}
                aria-pressed={draft.noneSelected}
                className={[
                  'w-full min-h-[52px] px-5 rounded-2xl text-[15px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-all border disabled:opacity-50 disabled:cursor-not-allowed',
                  draft.noneSelected
                    ? 'bg-[#2E6B55] text-[#FFFFFF] border-[#2E6B55] shadow-[0_8px_22px_-8px_rgba(46,107,85,0.5)] hover:bg-[#225341]'
                    : 'bg-[#FFFDF9]/86 backdrop-blur-md text-[#232924] border-[#E2DDD0] shadow-[0_8px_24px_-16px_rgba(44,40,30,0.12)] hover:border-[#2E6B55] hover:bg-[#FFFFFF]',
                ].join(' ')}
              >
                {draft.noneSelected ? (
                  <Check className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <Slash
                    className="w-4 h-4 text-[#5F665D]"
                    aria-hidden="true"
                  />
                )}
                <span>Chưa có phương án phù hợp</span>
              </button>

              {/* General Round Comment */}
              <Card padding="md" className="space-y-2.5">
                <label
                  htmlFor="round-general-comment"
                  className="block text-sm font-semibold text-[#232924]"
                >
                  Góp ý chung
                </label>

                <textarea
                  id="round-general-comment"
                  rows={3}
                  disabled={isDeadlinePassed || isSubmitting}
                  maxLength={GENERAL_COMMENT_MAX}
                  value={draft.generalComment}
                  onChange={(event) =>
                    handleChangeGeneralComment(event.target.value)
                  }
                  placeholder="Nhập góp ý chung (không bắt buộc)..."
                  className="w-full rounded-xl bg-[#F7F5EE] border border-[#E2DDD0] px-4 py-3 text-[15px] text-[#232924] placeholder:text-[#8C9187] leading-relaxed focus:bg-[#FFFFFF] focus:border-[#2E6B55] focus:outline-none focus:ring-2 focus:ring-[#2E6B55]/15 disabled:opacity-60 resize-y"
                />

                {draft.generalComment.length > 0 && (
                  <div className="flex items-center justify-between text-xs text-[#5F665D] tabular-nums">
                    <span>
                      {draft.generalComment.length}/{GENERAL_COMMENT_MAX}
                    </span>
                    {!isDeadlinePassed && !isSubmitting && (
                      <button
                        type="button"
                        onClick={() => handleChangeGeneralComment('')}
                        className="font-medium text-[#5F665D] hover:text-[#232924] hover:underline cursor-pointer"
                      >
                        Xóa
                      </button>
                    )}
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* Single Fixed Bottom Action Bar (Voting mode only) */}
      {showStickyActionBar && openRound && canVoteNow && (
        <div
          role="region"
          aria-label="Gửi phiếu bình chọn"
          className="fixed bottom-0 left-0 right-0 z-30 bg-[#FFFDF9]/90 backdrop-blur-xl border-t border-[#E2DDD0] shadow-[0_-10px_28px_-14px_rgba(44,40,30,0.16)]"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-[#232924] tabular-nums truncate">
              {stickySummaryText}
            </span>

            <div className="flex items-center gap-2 shrink-0">
              {hasAnyContent && !isDeadlinePassed && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isSubmitting}
                  leftIcon={<RotateCcw className="w-4 h-4" />}
                  onClick={handleResetDraft}
                >
                  Xóa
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

      {/* Full-Screen Immersive Art Viewer */}
      {openRound && (
        <FullScreenImageViewer
          option={viewingOption}
          options={options}
          initialImageIndex={viewerState?.imageIndex ?? 0}
          votingMethod={openRound.votingMethod}
          exhibitionMode={effectiveExhibitionMode}
          isSelected={
            canVoteNow && viewingOption
              ? draft.selectedOptionIds.includes(viewingOption.optionId)
              : false
          }
          isFavorite={
            canVoteNow && viewingOption
              ? draft.favoriteOptionId === viewingOption.optionId
              : false
          }
          rankIndex={
            canVoteNow && viewingOption
              ? getOptionRankIndex(draft, viewingOption.optionId)
              : null
          }
          onClose={() => setViewerState(null)}
          onActiveOptionChange={(nextOptionId) =>
            setViewerState((prev) =>
              prev && prev.optionId !== nextOptionId
                ? { ...prev, optionId: nextOptionId }
                : prev
            )
          }
          onToggleSelect={handleToggleSelect}
          onToggleFavorite={handleToggleFavorite}
          onSetRank={handleSetRank}
        />
      )}

      {/* Concise Confirmation & Overwrite Warning Modal (Voting mode only) */}
      <Modal
        isOpen={canVoteNow && isSubmitModalOpen}
        onClose={() => {
          if (!isSubmitting) {
            setIsSubmitModalOpen(false);
            setSubmitError(null);
          }
        }}
        title={
          hasExistingBallot
            ? 'Cập nhật phiếu'
            : derivedState === 'comment_only'
              ? 'Xác nhận gửi góp ý'
              : 'Xác nhận gửi phiếu'
        }
        subtitle={
          selectedMember
            ? `${selectedMember.displayName} · ${openRound?.name ?? project.name}`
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
              Quay lại
            </Button>
            <Button
              variant="primary"
              size="md"
              isLoading={isSubmitting}
              leftIcon={<Send className="w-4 h-4" />}
              onClick={() => void handleConfirmSubmitBallot()}
            >
              {hasExistingBallot
                ? 'Gửi thay thế'
                : derivedState === 'comment_only'
                  ? 'Gửi góp ý'
                  : 'Gửi phiếu'}
            </Button>
          </>
        }
      >
        {openRound && selectedMember && (
          <div className="space-y-4">
            {/* Concise Overwrite Warning */}
            {hasExistingBallot && (
              <div
                role="alert"
                className="rounded-xl border border-[#E8CFA1] bg-[#FBF3E4] px-3.5 py-2.5 flex items-start gap-2 text-xs sm:text-sm text-[#633F0D]"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Gửi mới sẽ thay thế toàn bộ phiếu cũ của{' '}
                  <strong>{selectedMember.displayName}</strong>.
                </span>
              </div>
            )}

            {/* Selections Summary */}
            {derivedState === 'none_suitable' ? (
              <div className="rounded-lg border border-[#E2DDD0] bg-[#F7F5EE] px-4 py-3 text-sm font-medium text-[#232924]">
                Chưa có phương án phù hợp
              </div>
            ) : derivedState === 'comment_only' ? (
              <div className="rounded-lg border border-[#E2DDD0] bg-[#F7F5EE] px-4 py-3 text-sm font-medium text-[#232924]">
                Chỉ góp ý (chưa chọn logo)
              </div>
            ) : openRound.votingMethod === 'top_3_ranking' ? (
              <div className="space-y-2">
                {draft.top3Rankings.map((optId, idx) => {
                  const opt = optId ? optionById.get(optId) : null;
                  if (!opt) return null;
                  return (
                    <div
                      key={idx}
                      className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5 flex items-center gap-3"
                    >
                      <span className="text-xs font-semibold text-[#2E6B55] w-16 shrink-0 tabular-nums">
                        Hạng {idx + 1} ({TOP3_POINTS[idx]}đ)
                      </span>
                      <div className="w-11 h-9 rounded border border-[#E2DDD0] bg-[#F7F5EE] p-1 flex items-center justify-center shrink-0">
                        <img
                          src={getCloudinaryThumbnailUrl(
                            opt.coverImageUrl,
                            160
                          )}
                          alt={`Phương án ${opt.code}`}
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                      <span className="text-sm font-medium text-[#232924] truncate">
                        Phương án {opt.code}
                        {opt.conceptName ? ` — ${opt.conceptName}` : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2">
                {draft.selectedOptionIds.map((optId) => {
                  const opt = optionById.get(optId);
                  if (!opt) return null;
                  const isFav =
                    openRound.votingMethod === 'multiple_with_favorite' &&
                    draft.favoriteOptionId === optId;
                  return (
                    <div
                      key={optId}
                      className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-9 rounded border border-[#E2DDD0] bg-[#F7F5EE] p-1 flex items-center justify-center shrink-0">
                          <img
                            src={getCloudinaryThumbnailUrl(
                              opt.coverImageUrl,
                              160
                            )}
                            alt={`Phương án ${opt.code}`}
                            className="max-w-full max-h-full object-contain"
                          />
                        </div>
                        <span className="text-sm font-medium text-[#232924] truncate">
                          Phương án {opt.code}
                          {opt.conceptName ? ` — ${opt.conceptName}` : ''}
                        </span>
                      </div>

                      {isFav && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E460E] shrink-0">
                          <Star className="w-3.5 h-3.5" fill="currentColor" />
                          Ưu tiên nhất
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Per-Logo Comments */}
            {Object.keys(trimmedLogoComments).length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#E2DDD0]">
                <div className="text-xs font-medium text-[#5F665D]">
                  Góp ý theo logo
                </div>
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {Object.entries(trimmedLogoComments).map(([optId, text]) => {
                    const opt = optionById.get(optId);
                    return (
                      <div
                        key={optId}
                        className="rounded-lg bg-[#F7F5EE] border border-[#E2DDD0] px-3 py-2 space-y-0.5"
                      >
                        <div className="text-xs font-semibold text-[#2E6B55]">
                          Phương án {opt?.code ?? optId}
                        </div>
                        <p className="text-xs text-[#232924] whitespace-pre-line leading-relaxed">
                          {text}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* General Comment */}
            {trimmedGeneralComment && (
              <div className="space-y-1 pt-2 border-t border-[#E2DDD0]">
                <div className="text-xs font-medium text-[#5F665D]">
                  Góp ý chung
                </div>
                <p className="rounded-lg bg-[#F7F5EE] border border-[#E2DDD0] px-3 py-2 text-xs text-[#232924] whitespace-pre-line leading-relaxed">
                  {trimmedGeneralComment}
                </p>
              </div>
            )}

            {/* Real Firestore Error Alert */}
            {submitError && (
              <div
                role="alert"
                className="rounded-xl border border-[#F0C6C2] bg-[#FDF2F1] px-3.5 py-2.5 text-xs text-[#7F241C] leading-relaxed"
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
