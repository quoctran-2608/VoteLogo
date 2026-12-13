import { ArrowRight, ExternalLink } from 'lucide-react';
import { getProjectCoverArt } from '../../data/demoData';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import type { AppRoute, MemberRecord, ProjectRecord } from '../../types';
import { VOTING_METHOD_META } from '../../utils/validation';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { SpecimenImage } from '../../components/ui/SpecimenImage';
import { TableSkeleton } from '../../components/ui/LoadingState';

interface AdminOverviewPageProps {
  projects: ProjectRecord[];
  members: MemberRecord[];
  loading: boolean;
  onNavigate: (route: AppRoute) => void;
}

export function AdminOverviewPage({
  projects,
  members,
  loading,
  onNavigate,
}: AdminOverviewPageProps) {
  const activeProjectsCount = projects.filter(
    (p) => p.status !== 'archived'
  ).length;
  const projectsWithOpenRound = projects.filter((p) =>
    Boolean(p.openRoundId)
  ).length;
  const totalRoundsCount = projects.reduce((sum, p) => sum + p.roundCount, 0);
  const activeMembersCount = members.filter((m) => m.active).length;

  const metrics = [
    { label: 'Dự án hoạt động', value: activeProjectsCount },
    { label: 'Dự án có vòng đang mở', value: projectsWithOpenRound },
    { label: 'Tổng vòng bình chọn', value: totalRoundsCount },
    { label: 'Thành viên hiển thị', value: activeMembersCount },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs text-[#5F665D]">
            Dữ liệu trực tiếp từ Cloud Firestore
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
            Tổng quan
          </h1>
          <p className="text-sm text-[#5F665D]">
            Theo dõi nhanh dự án, vòng bình chọn và danh sách thành viên trên hệ
            thống.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          rightIcon={<ArrowRight className="w-4 h-4" />}
          onClick={() => onNavigate({ area: 'admin', page: 'projects' })}
        >
          Quản lý dự án &amp; vòng
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-[#E2DDD0] bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl">
        {metrics.map((metric, idx) => (
          <div
            key={metric.label}
            className={[
              'p-5 sm:p-6',
              idx % 2 === 1 ? 'border-l border-[#E2DDD0] lg:border-l-0' : '',
              idx >= 2 ? 'border-t border-[#E2DDD0] lg:border-t-0' : '',
            ].join(' ')}
          >
            <div className="text-xs text-[#5F665D]">{metric.label}</div>
            <div className="mt-2 text-2xl sm:text-3xl font-semibold text-[#232924] tabular-nums">
              {loading ? '—' : metric.value}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-7 space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-base font-semibold text-[#232924]">
              Dự án thiết kế
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ area: 'admin', page: 'projects' })}
              className="text-xs font-medium text-[#2E6B55] hover:underline cursor-pointer"
            >
              Xem tất cả
            </button>
          </div>

          {loading ? (
            <TableSkeleton rows={2} />
          ) : (
            <Card padding="none" className="divide-y divide-[#E2DDD0]">
              {projects.map((project) => {
                const coverSrc = project.coverImageUrl
                  ? getOptimizedCloudinaryUrl(project.coverImageUrl, 400)
                  : getProjectCoverArt(project.slug);
                const methodLabel = project.openRoundMethod
                  ? VOTING_METHOD_META[project.openRoundMethod].shortLabel
                  : '';

                return (
                  <div
                    key={project.projectId}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      {coverSrc ? (
                        <div className="w-20 rounded-lg overflow-hidden border border-[#E2DDD0] shrink-0">
                          <SpecimenImage
                            src={coverSrc}
                            alt={project.name}
                            code={project.slug}
                            aspectClassName="aspect-[4/3]"
                          />
                        </div>
                      ) : (
                        <div className="w-20 aspect-[4/3] rounded-lg border border-[#E2DDD0] bg-[#F7F5EE] flex items-center justify-center text-[11px] text-[#5F665D] shrink-0">
                          Dự án
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold text-[#232924] truncate">
                          {project.name}
                        </h3>
                        <div className="mt-1 text-xs text-[#5F665D] flex flex-wrap items-center gap-1.5">
                          <span
                            className={
                              project.openRoundId
                                ? 'font-medium text-[#2E6B55]'
                                : 'text-[#5F665D]'
                            }
                          >
                            {project.openRoundId
                              ? `Đang mở: ${project.openRoundName}`
                              : 'Chưa có vòng mở'}
                          </span>
                          {methodLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{methodLabel}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {project.roundCount} vòng
                          </span>
                          {project.status === 'archived' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Đã lưu trữ</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          onNavigate({ area: 'admin', page: 'projects' })
                        }
                      >
                        Quản lý
                      </Button>
                      {project.isPublished && (
                        <Button
                          variant="ghost"
                          size="sm"
                          rightIcon={<ExternalLink className="w-3.5 h-3.5" />}
                          onClick={() =>
                            onNavigate({
                              area: 'member',
                              page: 'gallery',
                              projectSlug: project.slug,
                            })
                          }
                        >
                          Gallery
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </section>

        <section className="xl:col-span-5 space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-base font-semibold text-[#232924]">
              Thành viên trên hệ thống
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ area: 'admin', page: 'members' })}
              className="text-xs font-medium text-[#2E6B55] hover:underline cursor-pointer"
            >
              Quản lý thành viên
            </button>
          </div>

          {loading ? (
            <TableSkeleton rows={4} />
          ) : (
            <Card padding="none" className="divide-y divide-[#E2DDD0]">
              {members.slice(0, 6).map((member) => (
                <div
                  key={member.memberId}
                  className="px-4 py-3.5 sm:px-5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#232924] truncate">
                      {member.displayName}
                    </div>
                    <div className="text-[11px] text-[#5F665D] font-mono truncate">
                      {member.memberId}
                    </div>
                  </div>
                  <span className="text-xs text-[#5F665D] whitespace-nowrap">
                    {member.active
                      ? member.isPreset
                        ? 'Mặc định'
                        : 'Mới thêm'
                      : 'Đã ẩn'}
                  </span>
                </div>
              ))}
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}
