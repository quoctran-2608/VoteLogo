import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  Images,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import {
  ACCEPTED_OPTION_FILE_INPUT,
  fetchCloudinaryServerStatus,
  getCloudinaryThumbnailUrl,
  uploadOptionImageSigned,
  validateOptionImageFile,
  type CloudinaryServerStatus,
} from '../../services/cloudinaryService';
import {
  createLogoOptionByAdmin,
  reorderLogoOptionsByAdmin,
  setProjectCoverByAdmin,
  subscribeRoundOptionsForAdmin,
  updateLogoOptionByAdmin,
} from '../../services/firestoreService';
import type {
  LogoOptionRecord,
  OptionImageAsset,
  ProjectRecord,
  VotingRoundRecord,
} from '../../types';
import {
  formatFileSizeLabel,
  generateFixedOptionId,
  generateImageAssetId,
  getNextOptionCode,
  IMAGE_CAPTION_MAX,
  MAX_OPTION_IMAGES,
  OPTION_CONCEPT_NAME_MAX,
  OPTION_DESCRIPTION_MAX,
  ROUND_STATUS_LABELS,
} from '../../utils/validation';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { Input, Textarea } from '../ui/Input';
import { GallerySkeleton } from '../ui/LoadingState';
import { Modal } from '../ui/Modal';
import { SpecimenImage } from '../ui/SpecimenImage';
import { FullScreenImageViewer } from '../member/FullScreenImageViewer';

interface RoundOptionsManagerProps {
  project: ProjectRecord;
  round: VotingRoundRecord;
  onBack: () => void;
}

interface UploadQueueItem {
  id: string;
  file: File;
  fileName: string;
  fileSize: number;
  progress: number;
  status: 'uploading' | 'error';
  errorMessage?: string;
}

export function RoundOptionsManager({
  project,
  round,
  onBack,
}: RoundOptionsManagerProps) {
  const { user, authReady, isAuthorizedAdmin } = useFirebase();

  const [options, setOptions] = useState<LogoOptionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [reorderErrorToast, setReorderErrorToast] = useState<string | null>(
    null
  );
  const [busyOptionId, setBusyOptionId] = useState<string | null>(null);
  const [isReordering, setIsReordering] = useState(false);
  const reorderingRef = useRef(false);
  const [viewerState, setViewerState] = useState<{
    optionId: string;
    imageIndex: number;
  } | null>(null);

  // Cloudinary server runtime configuration status
  const [cloudinaryStatus, setCloudinaryStatus] =
    useState<CloudinaryServerStatus | null>(null);
  const [checkingCloudinary, setCheckingCloudinary] = useState(true);
  const [cloudinaryStatusError, setCloudinaryStatusError] = useState<
    string | null
  >(null);

  // Create / Edit option modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingOption, setEditingOption] = useState<LogoOptionRecord | null>(
    null
  );
  const [draftOptionId, setDraftOptionId] = useState('');
  const [draftCode, setDraftCode] = useState('A');
  const [draftConceptName, setDraftConceptName] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftImages, setDraftImages] = useState<OptionImageAsset[]>([]);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftImagesCountRef = useRef(0);
  draftImagesCountRef.current = draftImages.length;

  const loadCloudinaryStatus = async () => {
    setCheckingCloudinary(true);
    setCloudinaryStatusError(null);
    try {
      const status = await fetchCloudinaryServerStatus();
      setCloudinaryStatus(status);
    } catch (err) {
      setCloudinaryStatus(null);
      setCloudinaryStatusError(
        err instanceof Error
          ? err.message
          : 'Không thể kết nối tới máy chủ kiểm tra cấu hình Cloudinary.'
      );
    } finally {
      setCheckingCloudinary(false);
    }
  };

  useEffect(() => {
    void loadCloudinaryStatus();
  }, []);

  useEffect(() => {
    if (!authReady || !user || !isAuthorizedAdmin) return;
    setLoading(true);
    setLoadError(null);

    const unsubscribe = subscribeRoundOptionsForAdmin(
      project.projectId,
      round.roundId,
      (items) => {
        setOptions(items);
        setLoading(false);
      },
      () => {
        setLoadError('Không thể tải danh sách phương án logo từ Firestore.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, isAuthorizedAdmin, project.projectId, round.roundId]);

  const isUploadingAny = uploadQueue.some((item) => item.status === 'uploading');
  const isResponseLocked = Boolean(round.hasResponses);
  const isRoundClosedOrCancelled =
    round.status === 'closed' || round.status === 'cancelled';
  const canAddNewOption =
    project.status !== 'archived' && !isRoundClosedOrCancelled;
  const canReorderOptions =
    project.status !== 'archived' && !isRoundClosedOrCancelled;
  const validOptionCount = options.filter(
    (opt) => opt.active && opt.images.length >= 1
  ).length;

  const openCreateModal = () => {
    if (!canAddNewOption) {
      setFeedbackNotice(
        'Vòng đã đóng, đã hủy hoặc dự án đã lưu trữ nên không thể thêm phương án mới.'
      );
      return;
    }
    const nextCode = getNextOptionCode(options.map((o) => o.code));
    setEditingOption(null);
    setDraftCode(nextCode);
    setDraftOptionId(generateFixedOptionId(nextCode));
    setDraftConceptName('');
    setDraftDescription('');
    setDraftImages([]);
    setUploadQueue([]);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (option: LogoOptionRecord) => {
    setEditingOption(option);
    setDraftCode(option.code);
    setDraftOptionId(option.optionId);
    setDraftConceptName(option.conceptName);
    setDraftDescription(option.description);
    setDraftImages(option.images.map((img) => ({ ...img })));
    setUploadQueue([]);
    setFormError(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (isSaving || isUploadingAny) return;
    setIsModalOpen(false);
  };

  const runSingleFileUpload = async (
    queueId: string,
    file: File,
    optionIdForUpload: string
  ) => {
    const currentCount = draftImagesCountRef.current;
    if (currentCount >= MAX_OPTION_IMAGES) {
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === queueId
            ? {
                ...q,
                status: 'error',
                progress: 0,
                errorMessage: `Phương án đã đạt giới hạn tối đa ${MAX_OPTION_IMAGES} ảnh.`,
              }
            : q
        )
      );
      return;
    }

    const clientError = validateOptionImageFile(file);
    if (clientError) {
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === queueId
            ? {
                ...q,
                status: 'error',
                progress: 0,
                errorMessage: clientError,
              }
            : q
        )
      );
      return;
    }

    setUploadQueue((prev) =>
      prev.map((q) =>
        q.id === queueId
          ? { ...q, status: 'uploading', progress: 4, errorMessage: undefined }
          : q
      )
    );

    try {
      const uploaded = await uploadOptionImageSigned({
        file,
        projectId: project.projectId,
        roundId: round.roundId,
        optionId: optionIdForUpload,
        currentImageCount: draftImagesCountRef.current,
        onProgress: (percent) => {
          setUploadQueue((prev) =>
            prev.map((q) =>
              q.id === queueId ? { ...q, progress: percent } : q
            )
          );
        },
      });

      const newAsset: OptionImageAsset = {
        id: generateImageAssetId(),
        secureUrl: uploaded.secureUrl,
        publicId: uploaded.publicId,
        version: uploaded.version,
        width: uploaded.width,
        height: uploaded.height,
        bytes: uploaded.bytes,
        format: uploaded.format,
        caption: '',
        isCover: false,
        sortOrder: 0,
        createdAtMs: Date.now(),
      };

      setDraftImages((prev) => {
        if (prev.length >= MAX_OPTION_IMAGES) return prev;
        const hasCover = prev.some((img) => img.isCover);
        const next = [
          ...prev,
          {
            ...newAsset,
            isCover: !hasCover && prev.length === 0,
            sortOrder: prev.length,
          },
        ];
        return next;
      });

      // Remove completed item from queue
      setUploadQueue((prev) => prev.filter((q) => q.id !== queueId));
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Không thể tải ảnh lên Cloudinary. Vui lòng thử lại.';
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === queueId
            ? { ...q, status: 'error', progress: 0, errorMessage: message }
            : q
        )
      );
    }
  };

  const enqueueFiles = (fileList: FileList | File[]) => {
    setFormError(null);
    if (!cloudinaryStatus?.configured) {
      setFormError(
        'Chưa cấu hình Secrets Cloudinary trên máy chủ. Không thể tải ảnh lên cho tới khi cấu hình đầy đủ.'
      );
      return;
    }

    const incomingFiles = Array.from(fileList);
    if (incomingFiles.length === 0) return;

    const activeUploadsCount = uploadQueue.filter(
      (q) => q.status === 'uploading'
    ).length;
    const remainingSlots = Math.max(
      0,
      MAX_OPTION_IMAGES - draftImages.length - activeUploadsCount
    );

    if (remainingSlots <= 0) {
      setFormError(
        `Phương án này đã đạt giới hạn tối đa ${MAX_OPTION_IMAGES} ảnh.`
      );
      return;
    }

    const acceptedFiles = incomingFiles.slice(0, remainingSlots);
    if (incomingFiles.length > remainingSlots) {
      setFormError(
        `Chỉ thêm được ${remainingSlots} ảnh nữa để không vượt quá giới hạn ${MAX_OPTION_IMAGES} ảnh mỗi phương án.`
      );
    }

    const newQueueItems: UploadQueueItem[] = acceptedFiles.map((file) => ({
      id: generateImageAssetId(),
      file,
      fileName: file.name,
      fileSize: file.size,
      progress: 0,
      status: 'uploading',
    }));

    setUploadQueue((prev) => [...prev, ...newQueueItems]);

    // Upload files sequentially to guarantee deterministic count enforcement & stable cover ordering
    void (async () => {
      for (const item of newQueueItems) {
        await runSingleFileUpload(item.id, item.file, draftOptionId);
      }
    })();
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    if (!cloudinaryStatus?.configured) return;
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      enqueueFiles(event.dataTransfer.files);
    }
  };

  const handleRetryQueueItem = (item: UploadQueueItem) => {
    void runSingleFileUpload(item.id, item.file, draftOptionId);
  };

  const handleDismissQueueItem = (queueId: string) => {
    setUploadQueue((prev) => prev.filter((q) => q.id !== queueId));
  };

  const handleSetDraftCover = (imageId: string) => {
    setDraftImages((prev) =>
      prev.map((img) => ({
        ...img,
        isCover: img.id === imageId,
      }))
    );
  };

  const handleUpdateDraftCaption = (imageId: string, caption: string) => {
    setDraftImages((prev) =>
      prev.map((img) =>
        img.id === imageId
          ? { ...img, caption: caption.slice(0, IMAGE_CAPTION_MAX) }
          : img
      )
    );
  };

  const handleMoveDraftImage = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= draftImages.length) return;
    setDraftImages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next.map((img, idx) => ({ ...img, sortOrder: idx }));
    });
  };

  const handleDetachDraftImage = (imageId: string) => {
    setDraftImages((prev) => {
      const remaining = prev.filter((img) => img.id !== imageId);
      const hasCover = remaining.some((img) => img.isCover);
      return remaining.map((img, idx) => ({
        ...img,
        isCover: hasCover ? img.isCover : idx === 0,
        sortOrder: idx,
      }));
    });
  };

  const handleSaveOption = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    if (isUploadingAny) {
      setFormError('Vui lòng chờ các ảnh đang tải hoàn tất trước khi lưu.');
      return;
    }

    setFormError(null);
    setIsSaving(true);
    try {
      if (editingOption) {
        const addedCount = Math.max(
          0,
          draftImages.length - editingOption.images.length
        );
        const res = await updateLogoOptionByAdmin(
          project,
          round,
          editingOption,
          {
            conceptName: draftConceptName,
            description: draftDescription,
            images: draftImages,
          },
          options
        );
        if (!res.ok) {
          setFormError(res.error);
          return;
        }
        setFeedbackNotice(
          isResponseLocked
            ? addedCount > 0
              ? `Đã bổ sung ${addedCount} ảnh mới cho Phương án ${editingOption.code} (các phiếu bình chọn trước đó được giữ nguyên).`
              : `Đã cập nhật mô tả, chú thích và thứ tự ảnh cho Phương án ${editingOption.code} (ảnh gốc và phiếu bình chọn được giữ nguyên).`
            : `Đã cập nhật Phương án ${editingOption.code} (${draftImages.length} ảnh).`
        );
      } else {
        if (isResponseLocked && draftImages.length < 1) {
          setFormError(
            'Vòng đang mở đã có phiếu yêu cầu phương án mới phải có ít nhất 1 ảnh trước khi lưu.'
          );
          return;
        }
        const res = await createLogoOptionByAdmin(
          project,
          round,
          {
            optionId: draftOptionId,
            code: draftCode,
            conceptName: draftConceptName,
            description: draftDescription,
            images: draftImages,
            active: true,
          },
          options,
          user.uid
        );
        if (!res.ok) {
          setFormError(res.error);
          return;
        }
        setFeedbackNotice(
          isResponseLocked
            ? `Đã thêm Phương án ${res.code} (${draftImages.length} ảnh) vào ${round.name}. Phương án mới bắt đầu từ 0 phiếu và toàn bộ phiếu cũ vẫn được giữ nguyên.`
            : `Đã tạo Phương án ${res.code} (${draftImages.length} ảnh) trong ${round.name}.`
        );
      }
      setIsModalOpen(false);
    } catch (err) {
      console.error('[VoteLogo] Failed to save logo option transaction:', err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isPermDenied = rawMsg.toLowerCase().includes('permission');
      setFormError(
        isPermDenied
          ? 'Firestore từ chối quyền lưu giao dịch phương án (permission-denied). Nội dung và các ảnh đã tải lên vẫn được giữ nguyên — bạn có thể xem chi tiết chẩn đoán trong Console, kiểm tra quyền Quản trị / trạng thái vòng hoặc thử lưu lại.'
          : 'Không thể lưu phương án lên Firestore. Nội dung và các ảnh đã tải lên vẫn được giữ nguyên — vui lòng kiểm tra kết nối mạng và thử lưu lại.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleOptionActive = async (option: LogoOptionRecord) => {
    setBusyOptionId(option.optionId);
    setFeedbackNotice(null);
    try {
      const res = await updateLogoOptionByAdmin(
        project,
        round,
        option,
        { active: !option.active },
        options
      );
      if (!res.ok) {
        setFeedbackNotice(res.error);
      } else {
        setFeedbackNotice(
          option.active
            ? `Đã ẩn Phương án ${option.code} (dữ liệu và ảnh lịch sử vẫn được giữ nguyên).`
            : `Đã hiển thị lại Phương án ${option.code}.`
        );
      }
    } catch {
      setFeedbackNotice('Không thể cập nhật trạng thái phương án.');
    } finally {
      setBusyOptionId(null);
    }
  };

  const handleReorderOption = async (index: number, direction: -1 | 1) => {
    if (reorderingRef.current) return;
    if (!canReorderOptions) {
      const msg =
        'Vòng đã đóng, đã hủy hoặc dự án đã lưu trữ nên không thể đổi thứ tự phương án logo.';
      setFeedbackNotice(msg);
      setReorderErrorToast(msg);
      return;
    }
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= options.length) return;
    const moved = options[index];
    const swappedWith = options[targetIndex];
    const nextOrder = [...options];
    nextOrder[index] = swappedWith;
    nextOrder[targetIndex] = moved;

    reorderingRef.current = true;
    setIsReordering(true);
    setBusyOptionId(moved.optionId);
    setReorderErrorToast(null);
    try {
      await reorderLogoOptionsByAdmin(
        project.projectId,
        round.roundId,
        nextOrder,
        isResponseLocked,
        [moved, swappedWith]
      );
    } catch (err) {
      console.error('[VoteLogo] Failed to reorder logo options:', err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isPermDenied = rawMsg.toLowerCase().includes('permission');
      const msg = isPermDenied
        ? 'Firestore từ chối lưu thứ tự mới (permission-denied). Vui lòng kiểm tra quyền Quản trị hoặc thử tải lại trang.'
        : 'Không thể lưu thứ tự phương án mới lên máy chủ (mạng gián đoạn hoặc dữ liệu vừa thay đổi). Vui lòng thử lại.';
      setFeedbackNotice(msg);
      setReorderErrorToast(msg);
    } finally {
      reorderingRef.current = false;
      setIsReordering(false);
      setBusyOptionId(null);
    }
  };

  const handleSetProjectCover = async (option: LogoOptionRecord) => {
    if (!option.coverImageUrl || project.status === 'archived') return;
    setBusyOptionId(option.optionId);
    setFeedbackNotice(null);
    try {
      await setProjectCoverByAdmin(project.projectId, option.coverImageUrl);
      setFeedbackNotice(
        `Đã chọn Phương án ${option.code} làm ảnh đại diện cho dự án “${project.name}”.`
      );
    } catch {
      setFeedbackNotice('Không thể cập nhật ảnh đại diện dự án trên Firestore.');
    } finally {
      setBusyOptionId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5F665D] hover:text-[#232924] self-start cursor-pointer min-h-[36px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại danh sách vòng — {project.name}
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2DDD0] pb-5">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5F665D] tabular-nums">
              <span>Phương án logo theo vòng</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  round.status === 'open'
                    ? 'text-[#2E6B55] font-semibold'
                    : round.status === 'gallery'
                      ? 'text-[#7A541C] font-semibold'
                      : 'font-medium text-[#232924]'
                }
              >
                {ROUND_STATUS_LABELS[round.status]}
              </span>
              <span aria-hidden="true">·</span>
              <span>{validOptionCount} phương án hợp lệ (có ảnh)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
              {round.name}
            </h1>
            <p className="text-sm text-[#5F665D]">
              Mỗi phương án có mã cố định (A, B, C…), ảnh đại diện và tối đa{' '}
              {MAX_OPTION_IMAGES} ảnh biến thể/mockup (PNG, JPG, WebP · ≤ 5 MB/ảnh)
              qua Cloudinary Signed Upload.
            </p>
          </div>

          <Button
            variant="primary"
            size="md"
            leftIcon={
              canAddNewOption ? (
                <Plus className="w-4 h-4" />
              ) : (
                <Lock className="w-4 h-4" />
              )
            }
            disabled={!canAddNewOption}
            onClick={openCreateModal}
          >
            {canAddNewOption
              ? 'Thêm phương án logo'
              : 'Vòng đã đóng / lưu trữ'}
          </Button>
        </div>
      </div>

      {isResponseLocked && (
        <Card
          padding="md"
          className="bg-[#EAF3EE] border-[#2E6B55]/35 text-sm text-[#232924]"
        >
          <div className="flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-[#2E6B55] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">
                Vòng này đã có phiếu bình chọn — áp dụng bảo toàn dữ liệu linh hoạt
              </p>
              <p className="text-xs text-[#495249] leading-relaxed">
                Bạn vẫn có thể thêm phương án logo mới, đổi vị trí hiển thị giữa
                các phương án, bổ sung ảnh biến thể/mockup và sửa chú thích hoặc
                mô tả. Các phiếu bầu, góp ý cũ, mã A/B/C…, ảnh gốc đã công bố và
                cấu hình phương thức bình chọn đều được bảo toàn nghiêm ngặt.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Cloudinary Server Secrets Check Banner */}
      {!checkingCloudinary &&
        (cloudinaryStatusError || !cloudinaryStatus?.configured) && (
          <Card
            padding="md"
            className="bg-[#F7F5EE] border-[#B87D2A]/60 space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-[#8F5D14] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-[#232924]">
                    Chưa kết nối Cloudinary Free (Signed Upload)
                  </h2>
                  <p className="text-xs text-[#5F665D] leading-relaxed">
                    {cloudinaryStatusError
                      ? cloudinaryStatusError
                      : 'Hệ thống không giả lập tải ảnh khi thiếu cấu hình máy chủ. Vui lòng khai báo đủ 3 biến bí mật (Secrets) trên máy chủ trong AI Studio để kích hoạt tải ảnh thật:'}
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={() => void loadCloudinaryStatus()}
              >
                Kiểm tra lại
              </Button>
            </div>

            {!cloudinaryStatusError && cloudinaryStatus && (
              <div className="rounded-lg bg-[#FFFFFF] border border-[#E2DDD0] p-3.5 space-y-2 text-xs text-[#232924]">
                <div className="font-medium">
                  Biến Secrets cần thiết (chỉ đọc trên server, không lộ ra trình duyệt):
                </div>
                <ul className="space-y-1 font-mono text-[12px] text-[#2E6B55]">
                  {(
                    cloudinaryStatus.missing.length > 0
                      ? cloudinaryStatus.missing
                      : [
                          'CLOUDINARY_CLOUD_NAME',
                          'CLOUDINARY_API_KEY',
                          'CLOUDINARY_API_SECRET',
                        ]
                  ).map((secretName) => (
                    <li key={secretName}>• {secretName}</li>
                  ))}
                </ul>
                <p className="text-[#5F665D] leading-relaxed pt-1">
                  Mở bảng <strong>Secrets</strong> trong AI Studio, thêm 3 khóa lấy từ{' '}
                  <strong>Cloudinary Dashboard → Settings → API Keys</strong> (gói
                  Free), sau đó tải lại trang để bắt đầu tải ảnh lên.
                </p>
              </div>
            )}
          </Card>
        )}

      {!checkingCloudinary && cloudinaryStatus?.configured && (
        <div className="flex items-center gap-2 text-xs text-[#2E6B55]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            Cloudinary Signed Upload đã sẵn sàng trên máy chủ (PNG, JPG, WebP ·
            tối đa 5 MB/ảnh · tối đa {MAX_OPTION_IMAGES} ảnh/phương án · không
            ghi đè ảnh lịch sử).
          </span>
        </div>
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
        <GallerySkeleton count={3} />
      ) : options.length === 0 ? (
        <EmptyState
          icon={<Images className="w-5 h-5" />}
          title="Vòng này chưa có phương án logo nào"
          description="Tạo phương án đầu tiên (Mã A) và tải lên ảnh đại diện cùng các biến thể/mockup để sẵn sàng mở vòng bình chọn."
          actionLabel={
            project.status !== 'archived'
              ? 'Tạo Phương án A đầu tiên'
              : undefined
          }
          onAction={project.status !== 'archived' ? openCreateModal : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {options.map((option, index) => {
            const isBusy = busyOptionId === option.optionId;
            const hasImages = option.images.length > 0;
            const isProjectCover = Boolean(
              option.coverImageUrl &&
                project.coverImageUrl === option.coverImageUrl
            );

            return (
              <Card
                key={option.optionId}
                padding="none"
                className={[
                  'overflow-hidden flex flex-col group',
                  !option.active ? 'opacity-65' : '',
                  isProjectCover
                    ? 'border-[#2E6B55] ring-1 ring-[#2E6B55]/25'
                    : '',
                ].join(' ')}
              >
                <div className="border-b border-[#E2DDD0] bg-[#F2EFE6]">
                  {hasImages ? (
                    <button
                      type="button"
                      onClick={() => {
                        const coverIdx = Math.max(
                          0,
                          option.images.findIndex((img) => img.isCover)
                        );
                        setViewerState({
                          optionId: option.optionId,
                          imageIndex: coverIdx,
                        });
                      }}
                      aria-label={`Xem toàn màn hình Phương án ${option.code}`}
                      className="block w-full text-left cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6B55]"
                    >
                      <SpecimenImage
                        src={
                          option.coverImageUrl
                            ? getCloudinaryThumbnailUrl(option.coverImageUrl, 640)
                            : ''
                        }
                        alt={
                          option.conceptName
                            ? `Phương án ${option.code} — ${option.conceptName}`
                            : `Phương án ${option.code}`
                        }
                        code={`Phương án ${option.code}`}
                        aspectClassName="aspect-[4/3]"
                      />
                    </button>
                  ) : (
                    <SpecimenImage
                      src=""
                      alt={
                        option.conceptName
                          ? `Phương án ${option.code} — ${option.conceptName}`
                          : `Phương án ${option.code}`
                      }
                      code={`Phương án ${option.code}`}
                      aspectClassName="aspect-[4/3]"
                    />
                  )}
                </div>

                {/* Variant / Mockup Mini Strip */}
                {option.images.length > 1 && (
                  <div className="px-4 pt-3 flex items-center gap-2 overflow-x-auto">
                    {option.images.slice(0, 5).map((img, imgIdx) => (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() =>
                          setViewerState({
                            optionId: option.optionId,
                            imageIndex: imgIdx,
                          })
                        }
                        aria-label={`Xem toàn màn hình ảnh ${imgIdx + 1} của Phương án ${option.code}`}
                        className={[
                          'w-12 h-10 rounded border overflow-hidden shrink-0 bg-[#FFFFFF] flex items-center justify-center p-0.5 cursor-zoom-in transition-colors hover:border-[#2E6B55]',
                          img.isCover
                            ? 'border-[#2E6B55]'
                            : 'border-[#E2DDD0]',
                        ].join(' ')}
                        title={img.caption || (img.isCover ? 'Ảnh đại diện' : 'Ảnh biến thể')}
                      >
                        <img
                          src={getCloudinaryThumbnailUrl(img.secureUrl, 160)}
                          alt={img.caption || `Biến thể ${option.code}`}
                          loading="lazy"
                          decoding="async"
                          className="max-w-full max-h-full object-contain"
                        />
                      </button>
                    ))}
                    {option.images.length > 5 && (
                      <button
                        type="button"
                        onClick={() =>
                          setViewerState({
                            optionId: option.optionId,
                            imageIndex: 5,
                          })
                        }
                        className="text-xs text-[#5F665D] hover:text-[#232924] tabular-nums shrink-0 cursor-pointer px-1"
                      >
                        +{option.images.length - 5}
                      </button>
                    )}
                  </div>
                )}

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5F665D] tabular-nums">
                      <span className="font-semibold text-[#2E6B55]">
                        Phương án {option.code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {option.images.length}/{MAX_OPTION_IMAGES} ảnh
                      </span>
                      {!option.active && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#8F5D14] font-medium">
                            Đang ẩn
                          </span>
                        </>
                      )}
                      {!hasImages && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#8F5D14]">Chưa có ảnh</span>
                        </>
                      )}
                      {isProjectCover && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[#2E6B55]">
                            <Star className="w-3 h-3" fill="currentColor" />
                            Ảnh đại diện dự án
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="text-base font-semibold text-[#232924]">
                      {option.conceptName || `Phương án ${option.code}`}
                    </h2>

                    {option.description ? (
                      <p className="text-sm text-[#5F665D] leading-relaxed line-clamp-3 whitespace-pre-line">
                        {option.description}
                      </p>
                    ) : (
                      <p className="text-xs text-[#8C9187]">
                        Chưa nhập mô tả ý tưởng cho phương án này.
                      </p>
                    )}

                    {option.clonedFromOptionId && (
                      <p className="text-[11px] text-[#5F665D] pt-1">
                        Nhân bản từ vòng trước · Tái sử dụng URL ảnh gốc
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#E2DDD0] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={
                          index === 0 ||
                          isBusy ||
                          isReordering ||
                          !canReorderOptions
                        }
                        onClick={() => void handleReorderOption(index, -1)}
                        aria-label={`Đưa Phương án ${option.code} lên trước`}
                        className="w-9 h-9 rounded-lg border border-[#E2DDD0] flex items-center justify-center text-[#5F665D] hover:text-[#232924] hover:bg-[#F7F5EE] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={
                          index === options.length - 1 ||
                          isBusy ||
                          isReordering ||
                          !canReorderOptions
                        }
                        onClick={() => void handleReorderOption(index, 1)}
                        aria-label={`Đưa Phương án ${option.code} xuống sau`}
                        className="w-9 h-9 rounded-lg border border-[#E2DDD0] flex items-center justify-center text-[#5F665D] hover:text-[#232924] hover:bg-[#F7F5EE] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {hasImages && project.status !== 'archived' && (
                        <Button
                          variant={isProjectCover ? 'ghost' : 'secondary'}
                          size="sm"
                          disabled={isBusy || isProjectCover}
                          leftIcon={
                            <Star
                              className="w-3.5 h-3.5"
                              fill={isProjectCover ? 'currentColor' : 'none'}
                            />
                          }
                          onClick={() => void handleSetProjectCover(option)}
                          title={
                            isProjectCover
                              ? 'Phương án này đang làm ảnh đại diện cho dự án'
                              : `Chọn Phương án ${option.code} làm ảnh đại diện của dự án`
                          }
                        >
                          {isProjectCover
                            ? 'Ảnh đại diện'
                            : 'Làm ảnh dự án'}
                        </Button>
                      )}
                      {!isResponseLocked && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          leftIcon={
                            option.active ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )
                          }
                          onClick={() => void handleToggleOptionActive(option)}
                        >
                          {option.active ? 'Ẩn' : 'Hiện'}
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Pencil className="w-3.5 h-3.5" />}
                        onClick={() => openEditModal(option)}
                      >
                        {isResponseLocked ? 'Bổ sung ảnh & Sửa' : 'Sửa & Ảnh'}
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal tạo / chỉnh sửa phương án & tải ảnh Cloudinary Signed Upload */}
      <Modal
        isOpen={isModalOpen}
        onClose={closeModal}
        title={
          editingOption
            ? `Chỉnh sửa Phương án ${editingOption.code}`
            : `Tạo Phương án ${draftCode}`
        }
        subtitle={`Vòng: ${round.name} · Mã cố định: ${draftCode} (không thể đổi sau khi tạo)`}
        size="xl"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              disabled={isSaving || isUploadingAny}
              onClick={closeModal}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="logo-option-form"
              isLoading={isSaving}
              disabled={isUploadingAny}
            >
              {editingOption ? 'Lưu phương án' : `Tạo Phương án ${draftCode}`}
            </Button>
          </>
        }
      >
        <form
          id="logo-option-form"
          onSubmit={handleSaveOption}
          className="space-y-6"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-3 space-y-1.5">
              <label className="block text-sm font-medium text-[#232924]">
                Mã cố định
              </label>
              <div className="min-h-[44px] rounded-lg bg-[#F7F5EE] border border-[#E2DDD0] px-4 flex items-center justify-between text-[15px] font-semibold text-[#2E6B55]">
                <span>Phương án {draftCode}</span>
                <span className="text-[11px] font-normal text-[#5F665D]">
                  Cố định
                </span>
              </div>
            </div>

            <div className="md:col-span-9">
              <Input
                id="option-concept-name"
                label="Tên concept (không bắt buộc)"
                placeholder="Ví dụ: Vòng tròn tĩnh lặng, Nét bút tối giản..."
                maxLength={OPTION_CONCEPT_NAME_MAX}
                value={draftConceptName}
                onChange={(event) => setDraftConceptName(event.target.value)}
              />
            </div>
          </div>

          <Textarea
            id="option-description"
            label="Mô tả ý tưởng"
            placeholder="Trình bày cảm hứng, bố cục, tỷ lệ biểu trưng và khả năng ứng dụng trên bìa sách, ấn phẩm..."
            maxLength={OPTION_DESCRIPTION_MAX}
            rows={3}
            value={draftDescription}
            onChange={(event) => setDraftDescription(event.target.value)}
          />

          {/* Multi-image Signed Upload Section */}
          <div className="space-y-3 pt-2 border-t border-[#E2DDD0]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#232924]">
                  Ảnh đại diện, biến thể &amp; mockup
                </h3>
                <p className="text-xs text-[#5F665D]">
                  Ảnh đầu tiên mặc định là ảnh đại diện. Hỗ trợ PNG, JPG, WebP ·
                  tối đa 5 MB/ảnh · tối đa {MAX_OPTION_IMAGES} ảnh/phương án.
                </p>
              </div>
              <span className="text-xs font-medium text-[#2E6B55] tabular-nums">
                {draftImages.length} / {MAX_OPTION_IMAGES} ảnh
              </span>
            </div>

            {isResponseLocked && (
              <div
                role="note"
                className="rounded-xl border border-[#E8CFA1] bg-[#FBF3E4] px-4 py-3 text-xs sm:text-sm text-[#633F0D] leading-relaxed flex items-start gap-2.5"
              >
                <Lock className="w-4 h-4 text-[#8F5D14] shrink-0 mt-0.5" />
                <span>
                  {editingOption
                    ? 'Chỉ bổ sung hình ảnh của cùng phương án thiết kế. Ảnh gốc đã công bố và những bình chọn trước đó sẽ được giữ nguyên.'
                    : 'Phương án mới cần có ít nhất 1 hình ảnh hợp lệ để hiển thị ngay trong vòng đang mở. Phương án bắt đầu từ 0 phiếu và toàn bộ phiếu cũ của thành viên vẫn được giữ nguyên.'}
                </span>
              </div>
            )}

            {!cloudinaryStatus?.configured ? (
              <div className="rounded-xl border border-dashed border-[#B87D2A] bg-[#F7F5EE] p-5 text-center space-y-2">
                <AlertCircle className="w-6 h-6 text-[#8F5D14] mx-auto" />
                <div className="text-sm font-medium text-[#232924]">
                  Chưa cấu hình Cloudinary Secrets trên máy chủ
                </div>
                <p className="text-xs text-[#5F665D] max-w-lg mx-auto leading-relaxed">
                  Vui lòng cấu hình{' '}
                  <span className="font-mono">CLOUDINARY_CLOUD_NAME</span>,{' '}
                  <span className="font-mono">CLOUDINARY_API_KEY</span> và{' '}
                  <span className="font-mono">CLOUDINARY_API_SECRET</span> trong
                  AI Studio Secrets rồi bấm Kiểm tra lại để tải ảnh thật.
                </p>
              </div>
            ) : (
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDrop}
                className={[
                  'rounded-xl border-2 border-dashed p-5 text-center transition-colors space-y-3',
                  isDragOver
                    ? 'border-[#2E6B55] bg-[#EAF3EE]'
                    : 'border-[#D6CFC0] bg-[#F7F5EE]',
                  draftImages.length >= MAX_OPTION_IMAGES
                    ? 'opacity-60 pointer-events-none'
                    : '',
                ].join(' ')}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_OPTION_FILE_INPUT}
                  className="hidden"
                  onChange={(event) => {
                    if (event.target.files) {
                      enqueueFiles(event.target.files);
                    }
                    event.target.value = '';
                  }}
                />
                <UploadCloud className="w-6 h-6 text-[#2E6B55] mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[#232924]">
                    Kéo thả nhiều ảnh vào đây hoặc chọn tệp từ thiết bị
                  </p>
                  <p className="text-xs text-[#5F665D]">
                    PNG, JPG, WebP · Tối đa 5 MB mỗi tệp · Còn lại{' '}
                    {Math.max(0, MAX_OPTION_IMAGES - draftImages.length)} vị trí
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={draftImages.length >= MAX_OPTION_IMAGES}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Chọn nhiều ảnh để tải lên
                </Button>
              </div>
            )}

            {/* Active / Failed Upload Queue with Progress & Retry */}
            {uploadQueue.length > 0 && (
              <div className="space-y-2">
                {uploadQueue.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] px-3.5 py-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 truncate font-medium text-[#232924]">
                        {item.fileName}{' '}
                        <span className="font-normal text-[#5F665D] tabular-nums">
                          ({formatFileSizeLabel(item.fileSize)})
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.status === 'uploading' ? (
                          <span className="text-[#2E6B55] font-medium tabular-nums">
                            {item.progress}%
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRetryQueueItem(item)}
                              className="inline-flex items-center gap-1 text-[#2E6B55] font-medium hover:underline cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Thử lại
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDismissQueueItem(item.id)}
                              aria-label="Xóa khỏi hàng đợi"
                              className="text-[#5F665D] hover:text-[#232924] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {item.status === 'uploading' ? (
                      <div className="h-1.5 w-full rounded-full bg-[#EAE6D9] overflow-hidden">
                        <div
                          className="h-full bg-[#2E6B55] transition-all duration-150"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    ) : (
                      <p className="text-xs text-[#A63429]">
                        {item.errorMessage || 'Tải ảnh thất bại.'}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Uploaded Images List: Cover Picker, Caption, Reorder, Detach */}
            {draftImages.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                {draftImages.map((img, idx) => {
                  const isEditingLockedRound = Boolean(
                    isResponseLocked && editingOption
                  );
                  const isLockedSavedImage = Boolean(
                    isEditingLockedRound &&
                      editingOption?.images.some(
                        (orig) =>
                          orig.id === img.id && orig.publicId === img.publicId
                      )
                  );
                  const isNewlyAddedInSession = Boolean(
                    isEditingLockedRound && !isLockedSavedImage
                  );

                  return (
                    <div
                      key={img.id}
                      className={[
                        'rounded-xl border overflow-hidden bg-[#FFFFFF] flex flex-col',
                        img.isCover
                          ? 'border-[#2E6B55] ring-1 ring-[#2E6B55]/20'
                          : isNewlyAddedInSession
                            ? 'border-[#B87D2A]/70'
                            : 'border-[#E2DDD0]',
                      ].join(' ')}
                    >
                      <div className="relative border-b border-[#E2DDD0]">
                        <SpecimenImage
                          src={getCloudinaryThumbnailUrl(img.secureUrl, 480)}
                          alt={
                            img.caption || `Ảnh ${idx + 1} - Phương án ${draftCode}`
                          }
                          code={`Ảnh ${idx + 1}`}
                          aspectClassName="aspect-[4/3]"
                          paddingClassName="p-2.5"
                        />
                        {!isEditingLockedRound ? (
                          <button
                            type="button"
                            onClick={() => handleSetDraftCover(img.id)}
                            className={[
                              'absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium border transition-colors cursor-pointer',
                              img.isCover
                                ? 'bg-[#2E6B55] text-[#FFFFFF] border-[#2E6B55]'
                                : 'bg-[#FFFFFF]/95 text-[#232924] border-[#E2DDD0] hover:border-[#2E6B55]',
                            ].join(' ')}
                          >
                            <Star
                              className="w-3.5 h-3.5"
                              fill={img.isCover ? 'currentColor' : 'none'}
                            />
                            {img.isCover ? 'Ảnh đại diện' : 'Đặt đại diện'}
                          </button>
                        ) : img.isCover ? (
                          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium bg-[#2E6B55] text-[#FFFFFF]">
                            <Star className="w-3.5 h-3.5" fill="currentColor" />
                            Ảnh đại diện (giữ nguyên)
                          </span>
                        ) : isNewlyAddedInSession ? (
                          <span className="absolute left-2.5 top-2.5 inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium bg-[#FBF3E4] border border-[#E8CFA1] text-[#6E4F1D]">
                            Ảnh bổ sung mới
                          </span>
                        ) : null}
                      </div>

                      <div className="p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5F665D] tabular-nums">
                          <span>
                            #{idx + 1} · {img.format.toUpperCase()}
                            {img.width > 0 && img.height > 0
                              ? ` · ${img.width}×${img.height}`
                              : ''}
                            {img.bytes > 0
                              ? ` · ${formatFileSizeLabel(img.bytes)}`
                              : ''}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveDraftImage(idx, -1)}
                              aria-label="Di chuyển ảnh sang trái"
                              className="w-7 h-7 rounded border border-[#E2DDD0] flex items-center justify-center text-[#5F665D] hover:text-[#232924] disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draftImages.length - 1}
                              onClick={() => handleMoveDraftImage(idx, 1)}
                              aria-label="Di chuyển ảnh sang phải"
                              className="w-7 h-7 rounded border border-[#E2DDD0] flex items-center justify-center text-[#5F665D] hover:text-[#232924] disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                            {!isLockedSavedImage ? (
                              <button
                                type="button"
                                onClick={() => handleDetachDraftImage(img.id)}
                                aria-label="Gỡ ảnh khỏi phương án"
                                title="Gỡ ảnh khỏi bản nháp hiện tại"
                                className="w-7 h-7 rounded border border-[#E2DDD0] flex items-center justify-center text-[#5F665D] hover:text-[#A63429] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <span
                                title="Ảnh đã công bố trước khi nhận phiếu được giữ nguyên"
                                className="inline-flex items-center gap-1 px-1.5 h-7 rounded border border-[#E2DDD0] bg-[#F7F5EE] text-[10px] text-[#5F665D]"
                              >
                                <Lock className="w-3 h-3" />
                                Giữ nguyên
                              </span>
                            )}
                          </div>
                        </div>

                        <input
                          type="text"
                          maxLength={IMAGE_CAPTION_MAX}
                          value={img.caption}
                          onChange={(event) =>
                            handleUpdateDraftCaption(img.id, event.target.value)
                          }
                          placeholder="Chú thích ảnh (ví dụ: Phiên bản đơn sắc, Mockup bìa sách...)"
                          className="w-full min-h-[38px] rounded-lg bg-[#F7F5EE] border border-[#E2DDD0] px-3 text-xs text-[#232924] placeholder:text-[#8C9187] focus:bg-[#FFFFFF] focus:border-[#2E6B55] focus:outline-none"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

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

      <FullScreenImageViewer
        option={
          viewerState
            ? options.find((o) => o.optionId === viewerState.optionId) ?? null
            : null
        }
        options={options}
        initialImageIndex={viewerState?.imageIndex ?? 0}
        exhibitionMode
        onClose={() => setViewerState(null)}
      />

      {reorderErrorToast && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-lg rounded-xl border border-[#F0C6C2] bg-[#FDF2F1] px-4 py-3 shadow-lg flex items-start justify-between gap-3 text-xs sm:text-sm text-[#7F241C]"
        >
          <span className="leading-relaxed">{reorderErrorToast}</span>
          <button
            type="button"
            onClick={() => setReorderErrorToast(null)}
            className="text-xs font-semibold text-[#7F241C] hover:underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}
    </div>
  );
}
