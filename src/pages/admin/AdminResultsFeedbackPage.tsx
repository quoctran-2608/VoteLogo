import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CalendarClock,
  Eye,
  Globe,
  Layers,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import {
  fetchProjectRoundsForAdmin,
  fetchRoundAnalyticsSnapshotForAdmin,
  type AdminRoundAnalyticsSnapshot,
} from '../../services/firestoreService';
import type {
  DesignApprovalDecision,
  LogoOptionRecord,
  ProjectRecord,
  PublishMode,
  VotingRoundRecord,
} from '../../types';
import { computeRoundAnalytics } from '../../utils/resultsAnalytics';
import {
  formatDeadlineLabel,
  formatTimestampLabel,
  PUBLISH_MODE_META,
  ROUND_STATUS_LABELS,
  VOTING_METHOD_META,
} from '../../utils/validation';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Select } from '../../components/ui/Input';
import { LoadingSpinner, TableSkeleton } from '../../components/ui/LoadingState';
import { SpecimenImage } from '../../components/ui/SpecimenImage';
import { ResultsBarChart } from '../../components/admin/ResultsBarChart';
import { VotingMatrixTable } from '../../components/admin/VotingMatrixTable';
import { FeedbackDirectory } from '../../components/admin/FeedbackDirectory';
import { AdminPublishApprovalExportPanel } from '../../components/admin/AdminPublishApprovalExportPanel';
import { ApprovalDecisionBanner } from '../../components/shared/ApprovalDecisionBanner';

interface AdminResultsFeedbackPageProps {
  projects: ProjectRecord[];
}

export function AdminResultsFeedbackPage({
  projects,
}: AdminResultsFeedbackPageProps) {
  const { authReady, user, isAuthorizedAdmin } = useFirebase();

  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [rounds, setRounds] = useState<VotingRoundRecord[]>([]);
  const [selectedRoundId, setSelectedRoundId] = useState<string>('');
  const [loadingRounds, setLoadingRounds] = useState(false);
  const [roundsError, setRoundsError] = useState<string | null>(null);

  const [snapshot, setSnapshot] = useState<AdminRoundAnalyticsSnapshot | null>(
    null
  );
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const [previewOption, setPreviewOption] = useState<LogoOptionRecord | null>(
    null
  );
  const [previewImageIdx, setPreviewImageIdx] = useState(0);

  // Pick initial project once projects arrive (preferring project with an open round)
  useEffect(() => {
    if (!selectedProjectId && projects.length > 0) {
      const preferred =
        projects.find((p) => Boolean(p.openRoundId)) ?? projects[0];
      setSelectedProjectId(preferred.projectId);
    }
  }, [projects, selectedProjectId]);

  const selectedProject = useMemo(
    () =>
      projects.find((p) => p.projectId === selectedProjectId) ??
      projects[0] ??
      null,
    [projects, selectedProjectId]
  );

  // On-demand fetch of rounds when Admin selects a project
  const loadRounds = useCallback(
    async (projectId: string, preferredRoundId?: string) => {
      if (!authReady || !user || !isAuthorizedAdmin) return;
      setLoadingRounds(true);
      setRoundsError(null);
      try {
        const fetched = await fetchProjectRoundsForAdmin(projectId);
        setRounds(fetched);
        if (fetched.length === 0) {
          setSelectedRoundId('');
          setSnapshot(null);
        } else {
          const stillExists =
            preferredRoundId &&
            fetched.some((r) => r.roundId === preferredRoundId);
          if (stillExists) {
            setSelectedRoundId(preferredRoundId);
          } else {
            // Prefer open round, then closed round with responses, then newest round
            const openRound = fetched.find((r) => r.status === 'open');
            const respondedRound = fetched.find((r) => r.hasResponses);
            const fallback = openRound ?? respondedRound ?? fetched[0];
            setSelectedRoundId(fallback.roundId);
          }
        }
      } catch (err) {
        setRounds([]);
        setSelectedRoundId('');
        setSnapshot(null);
        setRoundsError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách vòng bình chọn.'
        );
      } finally {
        setLoadingRounds(false);
      }
    },
    [authReady, user, isAuthorizedAdmin]
  );

  useEffect(() => {
    if (!selectedProject) {
      setRounds([]);
      setSelectedRoundId('');
      setSnapshot(null);
      return;
    }
    void loadRounds(selectedProject.projectId);
  }, [selectedProject, loadRounds]);

  // On-demand fetch of ballots + options + members when Admin opens/changes round or clicks Refresh
  const loadAnalyticsSnapshot = useCallback(
    async (projectId: string, roundId: string) => {
      if (!authReady || !user || !isAuthorizedAdmin) return;
      setLoadingSnapshot(true);
      setSnapshotError(null);
      try {
        const data = await fetchRoundAnalyticsSnapshotForAdmin(
          projectId,
          roundId
        );
        setSnapshot(data);
      } catch (err) {
        setSnapshot(null);
        setSnapshotError(
          err instanceof Error
            ? err.message
            : 'Không thể tải dữ liệu phiếu bình chọn từ Firestore.'
        );
      } finally {
        setLoadingSnapshot(false);
      }
    },
    [authReady, user, isAuthorizedAdmin]
  );

  useEffect(() => {
    if (!selectedProject || !selectedRoundId) {
      setSnapshot(null);
      return;
    }
    void loadAnalyticsSnapshot(selectedProject.projectId, selectedRoundId);
  }, [selectedProject, selectedRoundId, loadAnalyticsSnapshot]);

  const handleManualRefresh = () => {
    if (!selectedProject) return;
    if (selectedRoundId) {
      void loadAnalyticsSnapshot(selectedProject.projectId, selectedRoundId);
    } else {
      void loadRounds(selectedProject.projectId);
    }
  };

  const selectedRound = useMemo(() => {
    if (snapshot?.round && snapshot.round.roundId === selectedRoundId) {
      return snapshot.round;
    }
    return rounds.find((r) => r.roundId === selectedRoundId) ?? null;
  }, [snapshot, rounds, selectedRoundId]);

  const analytics = useMemo(() => {
    if (!snapshot || !selectedRound) return null;
    if (snapshot.round && snapshot.round.roundId !== selectedRound.roundId) {
      return null;
    }
    return computeRoundAnalytics({
      round: selectedRound,
      options: snapshot.options,
      ballots: snapshot.ballots,
      members: snapshot.members,
    });
  }, [snapshot, selectedRound]);

  const handleOpenPreview = (option: LogoOptionRecord) => {
    const coverIdx = Math.max(
      0,
      option.images.findIndex((img) => img.isCover)
    );
    setPreviewOption(option);
    setPreviewImageIdx(coverIdx);
  };

  const handleRoundMutated = useCallback(
    (updates: {
      publishMode?: PublishMode;
      publishedAtMs?: number | null;
      approval?: DesignApprovalDecision | null;
    }) => {
      setSnapshot((prev) => {
        if (!prev?.round) return prev;
        return {
          ...prev,
          round: {
            ...prev.round,
            ...(updates.publishMode !== undefined
              ? { publishMode: updates.publishMode }
              : {}),
            ...(updates.publishedAtMs !== undefined
              ? { publishedAtMs: updates.publishedAtMs }
              : {}),
            ...(updates.approval !== undefined
              ? { approval: updates.approval }
              : {}),
          },
        };
      });
      setRounds((prev) =>
        prev.map((r) =>
          r.roundId === selectedRoundId
            ? {
                ...r,
                ...(updates.publishMode !== undefined
                  ? { publishMode: updates.publishMode }
                  : {}),
                ...(updates.publishedAtMs !== undefined
                  ? { publishedAtMs: updates.publishedAtMs }
                  : {}),
                ...(updates.approval !== undefined
                  ? { approval: updates.approval }
                  : {}),
              }
            : r
        )
      );
    },
    [selectedRoundId]
  );

  const approvedOptionCoverUrl = useMemo(() => {
    const approvedId = selectedRound?.approval?.approvedOptionId;
    if (!approvedId || !analytics) return '';
    return (
      analytics.optionsByFixedOrder.find(
        (row) => row.option.optionId === approvedId
      )?.option.coverImageUrl ?? ''
    );
  }, [selectedRound, analytics]);

  const isBusy = loadingRounds || loadingSnapshot;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs text-[#73736D]">
            Phân tích dữ liệu thực tế từ Cloud Firestore · Chỉ hiển thị cho Quản
            trị viên
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#262626]">
            Kết quả và phân tích
          </h1>
          <p className="text-sm text-[#73736D] max-w-2xl">
            Tổng hợp phiếu bình chọn, tỷ lệ ủng hộ, ma trận thành viên và toàn
            bộ góp ý theo từng vòng. Số liệu được tính toán khi mở trang hoặc
            khi bấm tải lại.
          </p>
        </div>

        <Button
          variant="secondary"
          size="md"
          leftIcon={
            <RefreshCw
              className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`}
            />
          }
          onClick={handleManualRefresh}
          disabled={isBusy || !selectedProject}
          className="shrink-0"
        >
          {isBusy ? 'Đang tính toán...' : 'Tải lại số liệu'}
        </Button>
      </div>

      {/* Dynamic Governance & Publish Visibility Notice */}
      <div className="bg-[#FFFFFF] border border-[#E5E2DA] rounded-xl px-4 py-3.5 sm:px-5 flex items-start gap-3 text-xs sm:text-sm text-[#73736D]">
        {selectedRound?.publishMode === 'detailed' ? (
          <Globe
            className="w-4 h-4 text-[#8A6128] shrink-0 mt-0.5"
            aria-hidden="true"
          />
        ) : selectedRound?.publishMode === 'summary' ? (
          <Eye
            className="w-4 h-4 text-[#536B5D] shrink-0 mt-0.5"
            aria-hidden="true"
          />
        ) : (
          <Lock
            className="w-4 h-4 text-[#536B5D] shrink-0 mt-0.5"
            aria-hidden="true"
          />
        )}
        <p className="leading-relaxed">
          <strong className="font-semibold text-[#262626]">
            {selectedRound
              ? `Chế độ hiển thị hiện tại: ${PUBLISH_MODE_META[selectedRound.publishMode].label}.`
              : 'Mặc định giữ riêng tư cho Quản trị viên.'}
          </strong>{' '}
          Kết quả bình chọn chỉ mang tính tham khảo và hệ thống{' '}
          <strong className="font-medium text-[#262626]">
            không tự động phê duyệt
          </strong>{' '}
          phương án có nhiều phiếu nhất. Quản trị viên có thể công bố sau khi
          đóng vòng, ghi nhận phê duyệt chính thức và xuất CSV/JSON ở bên dưới.
        </p>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="Chưa có dự án nào trên hệ thống"
          description="Tạo dự án mới trong mục Dự án để bắt đầu cấu hình vòng bình chọn và thu thập phản hồi."
        />
      ) : (
        <>
          {/* Project & Round Selectors */}
          <Card padding="md" className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5">
                <Select
                  id="admin-results-project"
                  label="Dự án"
                  value={selectedProject?.projectId ?? ''}
                  onChange={(e) => {
                    setSelectedProjectId(e.target.value);
                    setSelectedRoundId('');
                    setSnapshot(null);
                  }}
                >
                  {projects.map((project) => (
                    <option key={project.projectId} value={project.projectId}>
                      {project.name} ({project.roundCount} vòng)
                    </option>
                  ))}
                </Select>
              </div>

              <div className="md:col-span-7">
                <Select
                  id="admin-results-round"
                  label="Vòng bình chọn"
                  value={selectedRoundId}
                  disabled={loadingRounds || rounds.length === 0}
                  onChange={(e) => setSelectedRoundId(e.target.value)}
                >
                  {loadingRounds ? (
                    <option value="">Đang tải danh sách vòng...</option>
                  ) : rounds.length === 0 ? (
                    <option value="">Dự án chưa có vòng bình chọn</option>
                  ) : (
                    rounds.map((round) => (
                      <option key={round.roundId} value={round.roundId}>
                        Vòng #{round.roundNumber} — {round.name} (
                        {ROUND_STATUS_LABELS[round.status]} ·{' '}
                        {VOTING_METHOD_META[round.votingMethod].shortLabel})
                      </option>
                    ))
                  )}
                </Select>
              </div>
            </div>

            {selectedRound && (
              <div className="pt-3 border-t border-[#E5E2DA] flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-[#73736D]">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="font-semibold text-[#262626]">
                    {VOTING_METHOD_META[selectedRound.votingMethod].label}
                    {selectedRound.maxSelections !== null &&
                    (selectedRound.votingMethod === 'multiple_choice' ||
                      selectedRound.votingMethod === 'multiple_with_favorite')
                      ? ` (tối đa ${selectedRound.maxSelections})`
                      : ''}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      selectedRound.status === 'open'
                        ? 'text-[#536B5D] font-semibold'
                        : ''
                    }
                  >
                    {ROUND_STATUS_LABELS[selectedRound.status]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#262626]">
                    {PUBLISH_MODE_META[selectedRound.publishMode].shortLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                    {formatDeadlineLabel(selectedRound.deadlineAtMs)}
                  </span>
                </div>

                {snapshot?.fetchedAtMs && (
                  <span className="tabular-nums">
                    Tính toán lúc {formatTimestampLabel(snapshot.fetchedAtMs)}
                  </span>
                )}
              </div>
            )}
          </Card>

          {/* Error states */}
          {(roundsError || snapshotError) && (
            <div
              role="alert"
              className="bg-[#FDF4F3] border border-[#EBCAC6] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3 text-sm text-[#8F2D22]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Không thể tải dữ liệu phân tích
                  </div>
                  <p className="text-xs mt-0.5 leading-relaxed">
                    {roundsError || snapshotError}
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleManualRefresh}
                className="shrink-0"
              >
                Thử lại
              </Button>
            </div>
          )}

          {/* Main Analytics Body */}
          {loadingRounds ? (
            <LoadingSpinner label="Đang tải danh sách vòng bình chọn..." />
          ) : rounds.length === 0 ? (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title="Dự án này chưa có vòng bình chọn nào"
              description="Vào mục Dự án để tạo vòng bình chọn và thêm phương án logo."
            />
          ) : loadingSnapshot ? (
            <div className="space-y-6">
              <LoadingSpinner label="Đang tải phiếu bình chọn và tính toán thống kê..." />
              <TableSkeleton rows={4} />
            </div>
          ) : analytics && selectedProject && selectedRound && user ? (
            <div className="space-y-10">
              {/* Official Approval Summary Banner (if recorded) */}
              <ApprovalDecisionBanner
                approval={selectedRound.approval}
                approvedOptionCoverUrl={approvedOptionCoverUrl}
              />

              {/* 6-KPI Summary Grid */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-[#262626]">
                    Tổng quan tham gia
                  </h2>
                  <span className="text-xs text-[#73736D] tabular-nums">
                    Danh sách hiện tại: {analytics.summary.activeMembersTotal}{' '}
                    thành viên đang hiển thị · Mọi thành viên có trọng số ngang
                    nhau
                  </span>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 bg-[#FFFFFF] border border-[#E5E2DA] rounded-xl overflow-hidden">
                  {[
                    {
                      label: 'Người tham gia',
                      value: analytics.summary.participatedCount,
                      subtext: 'Đã gửi phiếu hoặc góp ý',
                      accent: true,
                    },
                    {
                      label: 'Đã chọn logo',
                      value: analytics.summary.votedCount,
                      subtext: 'Chọn hoặc xếp hạng logo',
                      accent: false,
                    },
                    {
                      label: 'Chỉ góp ý',
                      value: analytics.summary.commentOnlyCount,
                      subtext: 'Không tính vào mẫu số tỷ lệ',
                      accent: false,
                    },
                    {
                      label: 'Chưa có PA phù hợp',
                      value: analytics.summary.noneSuitableCount,
                      subtext: 'Tính trong mẫu số tỷ lệ',
                      accent: false,
                    },
                    {
                      label: 'Chưa tham gia',
                      value: analytics.summary.notParticipatedCount,
                      subtext: 'Thành viên chưa gửi phản hồi',
                      accent: false,
                    },
                    {
                      label: 'Tổng số góp ý',
                      value: analytics.summary.totalCommentsCount,
                      subtext: `${analytics.summary.logoCommentsCount} theo logo · ${analytics.summary.generalCommentsCount} chung`,
                      accent: false,
                    },
                  ].map((metric, idx) => (
                    <div
                      key={metric.label}
                      className={[
                        'p-4 sm:p-5 border-[#E5E2DA]',
                        idx % 2 === 1 ? 'border-l md:border-l-0' : '',
                        idx >= 2 ? 'border-t md:border-t-0' : '',
                        idx % 3 !== 0 ? 'md:border-l xl:border-l-0' : '',
                        idx >= 3 ? 'md:border-t xl:border-t-0' : '',
                        idx > 0 ? 'xl:border-l' : '',
                      ].join(' ')}
                    >
                      <div className="text-xs text-[#73736D]">
                        {metric.label}
                      </div>
                      <div
                        className={[
                          'mt-2 text-2xl sm:text-3xl font-semibold tabular-nums',
                          metric.accent ? 'text-[#536B5D]' : 'text-[#262626]',
                        ].join(' ')}
                      >
                        {metric.value}
                      </div>
                      <div className="mt-1 text-[11px] text-[#73736D] leading-snug">
                        {metric.subtext}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Horizontal Bar Chart with Logo Thumbnails */}
              <ResultsBarChart
                analytics={analytics}
                onSelectOptionPreview={handleOpenPreview}
              />

              {/* Voting Matrix: Members x Logo Options */}
              <VotingMatrixTable analytics={analytics} />

              {/* Feedback Directory: By Logo, By Member, General */}
              <FeedbackDirectory analytics={analytics} />

              {/* Stage 08: Publish Results, Record Design Approval, Export CSV & JSON */}
              <AdminPublishApprovalExportPanel
                project={selectedProject}
                round={selectedRound}
                analytics={analytics}
                adminUid={user.uid}
                onRoundMutated={handleRoundMutated}
              />
            </div>
          ) : null}
        </>
      )}

      {/* Clean Option Preview Modal when Admin clicks a logo thumbnail in the chart */}
      {previewOption && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="option-preview-modal-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setPreviewOption(null)}
        >
          <div
            className="w-full max-w-2xl bg-[#FFFFFF] border border-[#E5E2DA] rounded-xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E5E2DA] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3
                  id="option-preview-modal-title"
                  className="text-base font-semibold text-[#262626] truncate"
                >
                  Phương án {previewOption.code}
                  {previewOption.conceptName
                    ? ` — ${previewOption.conceptName}`
                    : ''}
                </h3>
                {previewOption.images.length > 0 && (
                  <div className="text-xs text-[#73736D] tabular-nums">
                    Ảnh {previewImageIdx + 1}/{previewOption.images.length}
                    {previewOption.images[previewImageIdx]?.caption
                      ? ` · ${previewOption.images[previewImageIdx].caption}`
                      : ''}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewOption(null)}
                aria-label="Đóng xem trước"
                className="p-1.5 text-[#73736D] hover:text-[#262626] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="rounded-lg overflow-hidden border border-[#E5E2DA]">
                <SpecimenImage
                  src={
                    previewOption.images[previewImageIdx]?.secureUrl
                      ? getOptimizedCloudinaryUrl(
                          previewOption.images[previewImageIdx].secureUrl,
                          1200
                        )
                      : previewOption.coverImageUrl
                        ? getOptimizedCloudinaryUrl(
                            previewOption.coverImageUrl,
                            1200
                          )
                        : ''
                  }
                  alt={`Phương án ${previewOption.code}`}
                  code={previewOption.code}
                  aspectClassName="aspect-[4/3]"
                />
              </div>

              {previewOption.images.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {previewOption.images.map((img, idx) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setPreviewImageIdx(idx)}
                      className={[
                        'w-16 rounded-md overflow-hidden border shrink-0 cursor-pointer transition-colors',
                        idx === previewImageIdx
                          ? 'border-[#536B5D] ring-1 ring-[#536B5D]'
                          : 'border-[#E5E2DA] opacity-75 hover:opacity-100',
                      ].join(' ')}
                      aria-label={`Xem ảnh ${idx + 1}`}
                    >
                      <SpecimenImage
                        src={getOptimizedCloudinaryUrl(img.secureUrl, 160)}
                        alt={img.caption || `Ảnh ${idx + 1}`}
                        code={`${previewOption.code}-${idx + 1}`}
                        aspectClassName="aspect-[4/3]"
                        paddingClassName="p-1"
                      />
                    </button>
                  ))}
                </div>
              )}

              {previewOption.description && (
                <p className="text-sm text-[#73736D] leading-relaxed whitespace-pre-wrap">
                  {previewOption.description}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
