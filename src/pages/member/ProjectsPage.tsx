import { ArrowRight, BarChart3, FolderKanban } from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { getProjectCoverArt } from '../../data/demoData';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import type { AppRoute } from '../../types';
import { VOTING_METHOD_META } from '../../utils/validation';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { SpecimenImage } from '../../components/ui/SpecimenImage';
import { GallerySkeleton } from '../../components/ui/LoadingState';
import { EmptyState } from '../../components/ui/EmptyState';

interface ProjectsPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function ProjectsPage({ onNavigate }: ProjectsPageProps) {
  const { selectedMember, projects, projectsLoading } = useFirebase();

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8 sm:space-y-10">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E5E2DA]">
        <div className="space-y-2">
          <div className="text-xs text-[#73736D] flex flex-wrap items-center gap-2">
            <span>
              {selectedMember
                ? `Xin chào, ${selectedMember.displayName}`
                : 'Chưa chọn tên thành viên'}
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() =>
                onNavigate({ area: 'member', page: 'select-name' })
              }
              className="text-[#536B5D] hover:underline font-medium cursor-pointer"
            >
              Đổi tên người tham gia
            </button>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#262626]">
            Danh sách dự án
          </h1>
          <p className="text-[15px] text-[#73736D] max-w-2xl">
            Chọn dự án để hệ thống tự động mở đúng vòng bình chọn đang hoạt
            động. Các dự án khác nhau có thể bình chọn đồng thời.
          </p>
        </div>
      </div>

      {/* Live Firestore Projects Grid */}
      {projectsLoading ? (
        <GallerySkeleton count={2} />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-5 h-5" />}
          title="Chưa có dự án nào đang mở"
          description="Các dự án thiết kế sẽ hiển thị tại đây ngay khi quản trị viên mở đợt xem mẫu."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
          {projects.map((project, index) => {
            const coverSrc = project.coverImageUrl
              ? getOptimizedCloudinaryUrl(project.coverImageUrl, 900)
              : getProjectCoverArt(project.slug);
            const hasOpenRound = Boolean(project.openRoundId);
            const methodMeta = project.openRoundMethod
              ? VOTING_METHOD_META[project.openRoundMethod]
              : null;

            return (
              <Card
                key={project.projectId}
                padding="none"
                interactive
                className="overflow-hidden flex flex-col group"
              >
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
                  aria-label={`Mở dự án ${project.name}`}
                >
                  {coverSrc ? (
                    <SpecimenImage
                      src={coverSrc}
                      alt={`Ảnh đại diện dự án ${project.name}`}
                      code={`0${index + 1}`}
                      aspectClassName="aspect-[16/10]"
                    />
                  ) : (
                    <div className="aspect-[16/10] w-full bg-[#F3F1EC] flex flex-col items-center justify-center px-6 text-center">
                      <span className="text-xs font-medium text-[#73736D] tabular-nums">
                        Dự án 0{index + 1}
                      </span>
                      <span className="mt-2 text-lg font-semibold text-[#262626]">
                        {project.name}
                      </span>
                      <span className="mt-1 text-xs text-[#73736D]">
                        {hasOpenRound
                          ? project.openRoundName
                          : 'Chưa có vòng bình chọn đang mở'}
                      </span>
                    </div>
                  )}
                </button>

                <div className="p-5 sm:p-7 flex-1 flex flex-col justify-between gap-6">
                  <div className="space-y-3">
                    <div className="text-xs text-[#73736D] flex flex-wrap items-center gap-2 tabular-nums">
                      <span>Dự án 0{index + 1}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          hasOpenRound
                            ? 'font-medium text-[#536B5D]'
                            : 'text-[#73736D]'
                        }
                      >
                        {hasOpenRound
                          ? `Đang mở: ${project.openRoundName}`
                          : 'Chưa mở vòng bình chọn'}
                      </span>
                    </div>

                    <div>
                      <h2 className="text-xl sm:text-2xl font-semibold text-[#262626]">
                        {project.name}
                      </h2>
                      {project.subtitle && (
                        <p className="mt-1 text-sm font-medium text-[#536B5D]">
                          {project.subtitle}
                        </p>
                      )}
                    </div>

                    {project.description && (
                      <p className="text-sm text-[#73736D] leading-relaxed">
                        {project.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-4 border-t border-[#E5E2DA] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#73736D]">
                      <span>
                        {methodMeta
                          ? `Phương thức: ${methodMeta.label}`
                          : project.roundCount > 0
                            ? `${project.roundCount} vòng đã cấu hình · Đang chờ mở`
                            : 'Quản trị viên đang chuẩn bị vòng bình chọn'}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3">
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
                        {hasOpenRound
                          ? 'Vào vòng đang mở'
                          : 'Xem dự án & vòng bình chọn'}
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
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
