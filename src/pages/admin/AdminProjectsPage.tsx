import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  ExternalLink,
  FolderKanban,
  Layers,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { getProjectCoverArt } from '../../data/demoData';
import {
  getCloudinaryThumbnailUrl,
  getOptimizedCloudinaryUrl,
} from '../../services/cloudinaryService';
import {
  archiveProjectByAdmin,
  createProjectByAdmin,
  fetchProjectCoverCandidatesForAdmin,
  restoreProjectByAdmin,
  updateProjectByAdmin,
  type ProjectCoverCandidate,
} from '../../services/firestoreService';
import type { AppRoute, ProjectRecord, ProjectStatus } from '../../types';
import {
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_SUBTITLE_MAX,
  VOTING_METHOD_META,
} from '../../utils/validation';
import { ProjectRoundsManager } from '../../components/admin/ProjectRoundsManager';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { SpecimenImage } from '../../components/ui/SpecimenImage';
import { TableSkeleton } from '../../components/ui/LoadingState';
import { EmptyState } from '../../components/ui/EmptyState';

interface AdminProjectsPageProps {
  projects: ProjectRecord[];
  loading: boolean;
  onNavigate: (route: AppRoute) => void;
}

const STATUS_LABELS: Record<ProjectStatus, string> = {
  open: 'Đang mở',
  draft: 'Bản nháp',
  closed: 'Đã đóng',
  archived: 'Đã lưu trữ',
};

export function AdminProjectsPage({
  projects,
  loading,
  onNavigate,
}: AdminProjectsPageProps) {
  const { user } = useFirebase();

  const [managingRoundsProjectId, setManagingRoundsProjectId] = useState<
    string | null
  >(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>(
    'all'
  );
  const [pageNotice, setPageNotice] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(
    null
  );
  const [draftName, setDraftName] = useState('');
  const [draftSubtitle, setDraftSubtitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftStatus, setDraftStatus] =
    useState<Exclude<ProjectStatus, 'archived'>>('open');
  const [draftCoverImageUrl, setDraftCoverImageUrl] = useState('');
  const [coverCandidates, setCoverCandidates] = useState<
    ProjectCoverCandidate[]
  >([]);
  const [loadingCoverCandidates, setLoadingCoverCandidates] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Archive / Restore confirmation modal (never delete historical data)
  const [archivingProject, setArchivingProject] =
    useState<ProjectRecord | null>(null);
  const [isTogglingArchive, setIsTogglingArchive] = useState(false);

  useEffect(() => {
    if (!isModalOpen || !editingProject) {
      setCoverCandidates([]);
      setLoadingCoverCandidates(false);
      return;
    }

    let cancelled = false;
    setLoadingCoverCandidates(true);
    void fetchProjectCoverCandidatesForAdmin(editingProject.projectId)
      .then((items) => {
        if (!cancelled) {
          setCoverCandidates(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCoverCandidates([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingCoverCandidates(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isModalOpen, editingProject]);

  const managingRoundsProject = useMemo(
    () =>
      projects.find((p) => p.projectId === managingRoundsProjectId) ?? null,
    [projects, managingRoundsProjectId]
  );

  const filteredProjects = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    return projects.filter((project) => {
      const matchesStatus =
        statusFilter === 'all' || project.status === statusFilter;
      const matchesKeyword =
        !keyword ||
        project.name.toLowerCase().includes(keyword) ||
        project.subtitle.toLowerCase().includes(keyword) ||
        project.slug.toLowerCase().includes(keyword);
      return matchesStatus && matchesKeyword;
    });
  }, [projects, searchQuery, statusFilter]);

  if (managingRoundsProject) {
    return (
      <ProjectRoundsManager
        project={managingRoundsProject}
        onBack={() => setManagingRoundsProjectId(null)}
        onNavigate={onNavigate}
      />
    );
  }

  const openCreateModal = () => {
    setEditingProject(null);
    setDraftName('');
    setDraftSubtitle('');
    setDraftDescription('');
    setDraftStatus('open');
    setDraftCoverImageUrl('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (project: ProjectRecord) => {
    setEditingProject(project);
    setDraftName(project.name);
    setDraftSubtitle(project.subtitle);
    setDraftDescription(project.description);
    setDraftStatus(project.status === 'archived' ? 'draft' : project.status);
    setDraftCoverImageUrl(project.coverImageUrl || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setFormError(null);
    setIsSaving(true);

    try {
      if (editingProject) {
        const res = await updateProjectByAdmin(
          editingProject.projectId,
          {
            name: draftName,
            subtitle: draftSubtitle,
            description: draftDescription,
            coverImageUrl: draftCoverImageUrl,
            status:
              editingProject.status === 'archived' ? 'archived' : draftStatus,
          },
          editingProject
        );
        if (!res.ok) {
          setFormError(res.error);
          return;
        }
      } else {
        const res = await createProjectByAdmin(
          {
            name: draftName,
            subtitle: draftSubtitle,
            description: draftDescription,
            roundLabel: 'Chưa mở vòng bình chọn',
            status: draftStatus,
          },
          projects,
          user.uid
        );
        if (!res.ok) {
          setFormError(res.error);
          return;
        }
      }
      setIsModalOpen(false);
    } catch {
      setFormError(
        'Không thể lưu dự án lên Firestore. Vui lòng kiểm tra quyền quản trị và thử lại.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmArchiveToggle = async () => {
    if (!archivingProject) return;
    setIsTogglingArchive(true);
    setPageNotice(null);
    try {
      const res =
        archivingProject.status === 'archived'
          ? await restoreProjectByAdmin(archivingProject)
          : await archiveProjectByAdmin(archivingProject);

      if (!res.ok) {
        setPageNotice(res.error);
      } else {
        setPageNotice(
          archivingProject.status === 'archived'
            ? `Đã khôi phục dự án “${archivingProject.name}”.`
            : `Đã lưu trữ dự án “${archivingProject.name}” (ẩn khỏi trang thành viên nhưng bảo toàn toàn bộ dữ liệu lịch sử).`
        );
      }
      setArchivingProject(null);
    } catch {
      setPageNotice(
        'Không thể thay đổi trạng thái lưu trữ của dự án. Vui lòng kiểm tra lại vòng đang mở và quyền quản trị.'
      );
      setArchivingProject(null);
    } finally {
      setIsTogglingArchive(false);
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs text-[#5F665D]">
            Dữ liệu trực tiếp từ Cloud Firestore · Bảo toàn dữ liệu lịch sử
            (lưu trữ thay vì xóa)
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
            Dự án &amp; Vòng bình chọn
          </h1>
          <p className="text-sm text-[#5F665D]">
            Tạo, chỉnh sửa, lưu trữ dự án và cấu hình các vòng bình chọn độc lập
            cho từng dự án.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          leftIcon={<Plus className="w-4 h-4" />}
          onClick={openCreateModal}
          className="self-start sm:self-auto"
        >
          Tạo dự án mới
        </Button>
      </div>

      {pageNotice && (
        <Card
          padding="sm"
          className="text-sm text-[#232924] bg-[#EAF3EE] border-[#2E6B55]/30"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="leading-relaxed">{pageNotice}</p>
            <button
              type="button"
              onClick={() => setPageNotice(null)}
              className="text-xs font-medium text-[#2E6B55] hover:underline shrink-0 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </Card>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="w-full sm:max-w-sm">
          <Input
            id="admin-project-search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Tìm theo tên dự án..."
            leftIcon={<Search className="w-4 h-4" />}
            aria-label="Tìm kiếm dự án"
          />
        </div>

        <div
          role="tablist"
          aria-label="Lọc trạng thái dự án"
          className="inline-flex items-center p-1 bg-[#EAE6D9] rounded-lg gap-1 self-start sm:self-auto overflow-x-auto max-w-full"
        >
          {(
            [
              { key: 'all', label: 'Tất cả' },
              { key: 'open', label: 'Đang mở' },
              { key: 'draft', label: 'Bản nháp' },
              { key: 'closed', label: 'Đã đóng' },
              { key: 'archived', label: 'Đã lưu trữ' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={[
                'px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors min-h-[36px]',
                statusFilter === tab.key
                  ? 'bg-[#FFFFFF] text-[#232924]'
                  : 'text-[#5F665D] hover:text-[#232924]',
              ].join(' ')}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={3} />
      ) : filteredProjects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-5 h-5" />}
          title="Không có dự án phù hợp"
          description="Không tìm thấy dự án nào khớp bộ lọc hiện tại."
          actionLabel="Đặt lại bộ lọc"
          onAction={resetFilters}
        />
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F5EE] border-b border-[#E2DDD0] text-xs font-medium text-[#5F665D]">
                  <th className="py-3.5 px-5">Dự án</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">
                    Vòng bình chọn
                  </th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Trạng thái</th>
                  <th className="py-3.5 px-5 text-right whitespace-nowrap">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2DDD0] text-sm">
                {filteredProjects.map((project) => {
                  const coverSrc = project.coverImageUrl
                    ? getOptimizedCloudinaryUrl(project.coverImageUrl, 400)
                    : getProjectCoverArt(project.slug);
                  const isArchived = project.status === 'archived';
                  const openMethodLabel = project.openRoundMethod
                    ? VOTING_METHOD_META[project.openRoundMethod].shortLabel
                    : '';

                  return (
                    <tr
                      key={project.projectId}
                      className={[
                        'hover:bg-[#F7F5EE]/70 transition-colors',
                        isArchived ? 'opacity-75' : '',
                      ].join(' ')}
                    >
                      <td className="py-4 px-5">
                        <div className="flex items-center gap-3.5">
                          {coverSrc ? (
                            <div className="w-16 rounded-md overflow-hidden border border-[#E2DDD0] shrink-0 hidden sm:block">
                              <SpecimenImage
                                src={coverSrc}
                                alt={project.name}
                                code={project.slug}
                                aspectClassName="aspect-[4/3]"
                              />
                            </div>
                          ) : (
                            <div className="w-16 aspect-[4/3] rounded-md border border-[#E2DDD0] bg-[#F7F5EE] hidden sm:flex items-center justify-center text-[10px] text-[#5F665D] shrink-0">
                              Dự án
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[#232924]">
                              {project.name}
                            </div>
                            <div className="text-xs text-[#5F665D] mt-0.5 line-clamp-1">
                              {project.subtitle || project.description || project.slug}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="text-xs font-medium text-[#232924] tabular-nums">
                          {project.openRoundId
                            ? `Đang mở: ${project.openRoundName || '1 vòng'}`
                            : 'Chưa có vòng mở'}
                        </div>
                        <div className="text-[11px] text-[#5F665D] mt-0.5 tabular-nums">
                          {project.roundCount > 0
                            ? `${project.roundCount} vòng đã tạo`
                            : '0 vòng'}
                          {openMethodLabel ? ` · ${openMethodLabel}` : ''}
                        </div>
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap text-xs font-medium">
                        <span
                          className={
                            isArchived
                              ? 'text-[#5F665D]'
                              : 'text-[#2E6B55]'
                          }
                        >
                          {STATUS_LABELS[project.status]}
                        </span>
                      </td>

                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            leftIcon={<Layers className="w-3.5 h-3.5" />}
                            onClick={() =>
                              setManagingRoundsProjectId(project.projectId)
                            }
                          >
                            Vòng bình chọn
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            leftIcon={<Pencil className="w-3.5 h-3.5" />}
                            onClick={() => openEditModal(project)}
                          >
                            Sửa
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={
                              isArchived ? (
                                <ArchiveRestore className="w-3.5 h-3.5" />
                              ) : (
                                <Archive className="w-3.5 h-3.5" />
                              )
                            }
                            onClick={() => setArchivingProject(project)}
                          >
                            {isArchived ? 'Khôi phục' : 'Lưu trữ'}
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
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Modal tạo / chỉnh sửa dự án */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingProject ? 'Chỉnh sửa dự án' : 'Tạo dự án mới'}
        subtitle="Lưu trực tiếp lên Cloud Firestore. Dự án không thể xóa để bảo toàn dữ liệu lịch sử."
        size={editingProject ? 'lg' : 'md'}
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setIsModalOpen(false)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="project-admin-form"
              isLoading={isSaving}
            >
              {editingProject ? 'Cập nhật dự án' : 'Lưu dự án'}
            </Button>
          </>
        }
      >
        <form
          id="project-admin-form"
          onSubmit={handleSave}
          className="space-y-4"
        >
          <Input
            id="project-name-input"
            label="Tên dự án"
            placeholder="Ví dụ: Băng hà đến Giác ngộ"
            maxLength={PROJECT_NAME_MAX}
            required
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
          />
          <Input
            id="project-subtitle-input"
            label="Mô tả ngắn"
            placeholder="Mục tiêu hoặc phạm vi dự án"
            maxLength={PROJECT_SUBTITLE_MAX}
            value={draftSubtitle}
            onChange={(event) => setDraftSubtitle(event.target.value)}
          />
          {editingProject?.status !== 'archived' && (
            <Select
              id="project-status-select"
              label="Trạng thái hiển thị"
              value={draftStatus}
              onChange={(event) =>
                setDraftStatus(
                  event.target.value as Exclude<ProjectStatus, 'archived'>
                )
              }
            >
              <option value="open">Đang mở (Hiển thị với thành viên)</option>
              <option value="draft">Bản nháp (Chỉ Admin thấy)</option>
              <option value="closed">Đã đóng (Chỉ xem lịch sử/kết quả)</option>
            </Select>
          )}
          <Textarea
            id="project-desc-input"
            label="Mô tả chi tiết dự án"
            placeholder="Tiêu chí thẩm mỹ và ngữ cảnh ứng dụng logo..."
            maxLength={PROJECT_DESCRIPTION_MAX}
            value={draftDescription}
            onChange={(event) => setDraftDescription(event.target.value)}
            rows={3}
          />
          {editingProject && (
            <div className="space-y-2.5 pt-1 border-t border-[#E2DDD0]">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-sm font-medium text-[#232924]">
                  Ảnh đại diện dự án
                </span>
                {draftCoverImageUrl && (
                  <button
                    type="button"
                    onClick={() => setDraftCoverImageUrl('')}
                    className="text-xs font-medium text-[#5F665D] hover:text-[#232924] hover:underline cursor-pointer"
                  >
                    Bỏ ảnh đại diện
                  </button>
                )}
              </div>

              {loadingCoverCandidates ? (
                <p className="text-xs text-[#5F665D]">
                  Đang tải danh sách phương án logo...
                </p>
              ) : coverCandidates.length === 0 ? (
                <p className="text-xs text-[#5F665D]">
                  Chưa có phương án logo có ảnh nào trong dự án. Hãy thêm phương
                  án logo trong vòng bình chọn để chọn làm ảnh đại diện.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-0.5">
                  {coverCandidates.map((item) => {
                    const isSelected =
                      draftCoverImageUrl === item.coverImageUrl;
                    return (
                      <button
                        key={`${item.roundId}_${item.optionId}`}
                        type="button"
                        onClick={() =>
                          setDraftCoverImageUrl(item.coverImageUrl)
                        }
                        aria-pressed={isSelected}
                        className={[
                          'rounded-xl border p-2 text-left transition-all cursor-pointer flex flex-col gap-1.5',
                          isSelected
                            ? 'border-[#2E6B55] bg-[#EAF3EE]/60 ring-1 ring-[#2E6B55]/30'
                            : 'border-[#E2DDD0] bg-[#FFFFFF] hover:border-[#C8C0AE]',
                        ].join(' ')}
                      >
                        <div className="relative aspect-[4/3] w-full rounded-lg bg-[#F7F5EE] border border-[#E2DDD0]/70 overflow-hidden flex items-center justify-center p-1.5">
                          <img
                            src={getCloudinaryThumbnailUrl(
                              item.coverImageUrl,
                              320
                            )}
                            alt={`Phương án ${item.code}`}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="max-w-full max-h-full object-contain"
                          />
                          {isSelected && (
                            <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#2E6B55] text-white flex items-center justify-center">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#232924] truncate">
                            Phương án {item.code}
                          </div>
                          <div className="text-[11px] text-[#5F665D] truncate">
                            {item.conceptName || item.roundName}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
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

      {/* Modal xác nhận lưu trữ / khôi phục dự án */}
      <Modal
        isOpen={Boolean(archivingProject)}
        onClose={() => {
          if (!isTogglingArchive) setArchivingProject(null);
        }}
        title={
          archivingProject?.status === 'archived'
            ? 'Khôi phục dự án'
            : 'Lưu trữ dự án'
        }
        subtitle={archivingProject?.name}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              disabled={isTogglingArchive}
              onClick={() => setArchivingProject(null)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="md"
              isLoading={isTogglingArchive}
              onClick={handleConfirmArchiveToggle}
            >
              {archivingProject?.status === 'archived'
                ? 'Xác nhận khôi phục'
                : 'Xác nhận lưu trữ'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#5F665D] leading-relaxed">
          {archivingProject?.status === 'archived'
            ? 'Dự án sẽ được khôi phục về trạng thái hiển thị bình thường để tiếp tục quản lý vòng bình chọn.'
            : 'Dự án sẽ được chuyển sang kho Lưu trữ và ẩn khỏi khu vực thành viên. Hệ thống không xóa dữ liệu dự án để đảm bảo không bao giờ mất lịch sử các vòng bình chọn.'}
        </p>
      </Modal>
    </div>
  );
}
