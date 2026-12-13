import { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, FolderKanban } from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import { subscribeMemberParticipationStatus } from '../../services/firestoreService';
import type { AppRoute, ParticipationStatusRecord } from '../../types';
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

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <h1 className="text-2xl sm:text-3xl font-semibold text-[#262626]">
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
          {projects.map((project) => {
            const hasRealCover = Boolean(project.coverImageUrl?.trim());
            const coverSrc = hasRealCover
              ? getOptimizedCloudinaryUrl(project.coverImageUrl, 900)
              : '';
            const hasOpenRound = Boolean(project.openRoundId);
            const hasAccurateOptionCount =
              hasOpenRound && project.logoCount > 0;
            const participation = statusByProjectId[project.projectId] ?? null;

            const personalStatusLabel = hasOpenRound
              ? participation
                ? PARTICIPATION_STATUS_LABELS[participation.status]
                : 'Chưa bình chọn'
              : 'Chưa mở bình chọn';

            const primaryActionLabel = hasOpenRound
              ? participation
                ? 'Cập nhật phiếu'
                : 'Bình chọn'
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
                    className="block w-full text-left cursor-pointer border-b border-[#E5E2DA]"
                    aria-label={`Mở ${project.name}`}
                  >
                    <SpecimenImage
                      src={coverSrc}
                      alt={project.name}
                      code=""
                      aspectClassName="aspect-[16/10]"
                    />
                  </button>
                )}

                <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-6">
                  <div className="space-y-2">
                    <h2 className="text-xl font-semibold text-[#262626]">
                      {project.name}
                    </h2>

                    <div className="text-sm text-[#73736D] flex flex-wrap items-center gap-2 tabular-nums">
                      {hasAccurateOptionCount && (
                        <>
                          <span>{project.logoCount} phương án</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span
                        className={
                          participation
                            ? 'font-medium text-[#536B5D]'
                            : 'text-[#73736D]'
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
          className="text-xs text-[#9A9890] hover:text-[#73736D] transition-colors cursor-pointer min-h-[36px] px-1"
        >
          Quản trị
        </button>
      </div>
    </div>
  );
}
