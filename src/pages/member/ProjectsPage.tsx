import { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, FolderKanban } from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import {
  getCloudinaryResponsiveSrcSet,
  getCloudinaryThumbnailUrl,
} from '../../services/cloudinaryService';
import {
  subscribeMemberParticipationStatus,
  subscribeProjectActiveRound,
} from '../../services/firestoreService';
import type {
  AppRoute,
  ParticipationStatusRecord,
  VotingRoundRecord,
} from '../../types';
import { PARTICIPATION_STATUS_LABELS } from '../../utils/validation';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { SpecimenImage } from '../../components/ui/SpecimenImage';
import { GallerySkeleton } from '../../components/ui/LoadingState';
import { EmptyState } from '../../components/ui/EmptyState';

interface ProjectsPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function ProjectsPage({ onNavigate }: ProjectsPageProps) {
  const { authReady, user, selectedMember, projects, projectsLoading } =
    useFirebase();

  const [statusByProjectId, setStatusByProjectId] = useState<
    Record<string, ParticipationStatusRecord | null>
  >({});
  const [galleryRoundByProjectId, setGalleryRoundByProjectId] = useState<
    Record<string, VotingRoundRecord | null>
  >({});

  // Subscribe to current member's personal status on each project's open round
  useEffect(() => {
    if (!authReady || !user || !selectedMember || projects.length === 0) {
      setStatusByProjectId({});
      return;
    }

    const unsubscribes: Array<() => void> = [];

    for (const project of projects) {
      if (!project.openRoundId) continue;
      const unsub = subscribeMemberParticipationStatus(
        project.projectId,
        project.openRoundId,
        selectedMember.memberId,
        (record) => {
          setStatusByProjectId((prev) => ({
            ...prev,
            [project.projectId]: record,
          }));
        },
        () => {
          setStatusByProjectId((prev) => ({
            ...prev,
            [project.projectId]: null,
          }));
        }
      );
      unsubscribes.push(unsub);
    }

    return () => {
      unsubscribes.forEach((fn) => fn());
    };
  }, [authReady, user, selectedMember, projects]);

  // Discover gallery (exhibition) rounds for published projects that don't have an open voting round
  useEffect(() => {
    if (!authReady || !user || projects.length === 0) {
      setGalleryRoundByProjectId({});
      return;
    }

    const unsubscribes: Array<() => void> = [];

    for (const project of projects) {
      if (project.openRoundId) continue;
      const unsub = subscribeProjectActiveRound(
        project.projectId,
        (activeRound) => {
          setGalleryRoundByProjectId((prev) => ({
            ...prev,
            [project.projectId]:
              activeRound?.status === 'gallery' ? activeRound : null,
          }));
        },
        () => {
          setGalleryRoundByProjectId((prev) => ({
            ...prev,
            [project.projectId]: null,
          }));
        }
      );
      unsubscribes.push(unsub);
    }

    return () => {
      unsubscribes.forEach((fn) => fn());
    };
  }, [authReady, user, projects]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
        Dự án
      </h1>

      {projectsLoading ? (
        <GallerySkeleton count={2} />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-5 h-5" />}
          title="Chưa có dự án nào"
          description="Dự án sẽ hiển thị khi được mở."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {projects.map((project, projectIndex) => {
            const hasRealCover = Boolean(project.coverImageUrl?.trim());
            const coverSrc = hasRealCover
              ? getCloudinaryThumbnailUrl(project.coverImageUrl, 760, 'eco')
              : '';
            const coverSrcSet = hasRealCover
              ? getCloudinaryResponsiveSrcSet(
                  project.coverImageUrl,
                  [480, 760, 1020],
                  'eco'
                )
              : undefined;
            const hasOpenRound = Boolean(project.openRoundId);
            const galleryRound = !hasOpenRound
              ? galleryRoundByProjectId[project.projectId] ?? null
              : null;
            const hasGalleryRound = Boolean(galleryRound);
            const displayOptionCount = hasOpenRound
              ? project.logoCount
              : hasGalleryRound
                ? galleryRound?.validOptionCount ?? 0
                : 0;
            const hasAccurateOptionCount = displayOptionCount > 0;
            const participation = statusByProjectId[project.projectId] ?? null;
            const isGuestMode = !selectedMember;

            const personalStatusLabel = isGuestMode
              ? hasOpenRound
                ? 'Đang mở · Chế độ xem'
                : hasGalleryRound
                  ? 'Đang thưởng lãm'
                  : 'Chưa mở bình chọn'
              : hasOpenRound
                ? participation
                  ? PARTICIPATION_STATUS_LABELS[participation.status]
                  : 'Chưa bình chọn'
                : hasGalleryRound
                  ? 'Đang thưởng lãm'
                  : 'Chưa mở bình chọn';

            const primaryActionLabel = isGuestMode
              ? hasOpenRound || hasGalleryRound
                ? 'Xem triển lãm'
                : 'Xem dự án'
              : hasOpenRound
                ? participation
                  ? 'Cập nhật phiếu'
                  : 'Bình chọn'
                : hasGalleryRound
                  ? 'Xem triển lãm'
                  : 'Xem dự án';

            return (
              <Card
                key={project.projectId}
                padding="none"
                interactive
                className="overflow-hidden flex flex-col"
              >
                {hasRealCover && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate({
                        area: 'member',
                        page: 'gallery',
                        projectSlug: project.slug,
                      })
                    }
                    className="block w-full text-left cursor-pointer border-b border-[#E2DDD0]"
                    aria-label={`Mở ${project.name}`}
                  >
                    <SpecimenImage
                      src={coverSrc}
                      srcSet={coverSrcSet}
                      sizes="(max-width: 767px) 94vw, 480px"
                      priority={projectIndex < 2}
                      alt={project.name}
                      code=""
                      aspectClassName="aspect-[16/10]"
                    />
                  </button>
                )}

                <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-6">
                  <div className="space-y-2">
                    <h2 className="text-xl font-semibold text-[#232924]">
                      {project.name}
                    </h2>

                    <div className="text-sm text-[#5F665D] flex flex-wrap items-center gap-2 tabular-nums">
                      {hasAccurateOptionCount && (
                        <>
                          <span>{displayOptionCount} phương án</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span
                        className={
                          hasOpenRound && participation
                            ? 'font-medium text-[#2E6B55]'
                            : hasGalleryRound
                              ? 'font-medium text-[#7A541C]'
                              : 'text-[#5F665D]'
                        }
                      >
                        {personalStatusLabel}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Button
                      variant="primary"
                      size="md"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                      onClick={() =>
                        onNavigate({
                          area: 'member',
                          page: 'gallery',
                          projectSlug: project.slug,
                        })
                      }
                      className="flex-1"
                    >
                      {primaryActionLabel}
                    </Button>
                    <Button
                      variant="secondary"
                      size="md"
                      leftIcon={<BarChart3 className="w-4 h-4" />}
                      onClick={() =>
                        onNavigate({
                          area: 'member',
                          page: 'results',
                          projectSlug: project.slug,
                        })
                      }
                    >
                      Kết quả
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Discreet Admin entry link outside the voting flow */}
      <div className="pt-4 flex justify-end">
        <button
          type="button"
          onClick={() => onNavigate({ area: 'admin', page: 'overview' })}
          className="text-xs text-[#8C9187] hover:text-[#5F665D] transition-colors cursor-pointer min-h-[36px] px-1"
        >
          Quản trị
        </button>
      </div>
    </div>
  );
}
