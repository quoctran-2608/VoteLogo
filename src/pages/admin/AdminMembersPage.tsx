import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import {
  approveMemberRequestAtomically,
  createMemberRecord,
  rejectMemberRequestByAdmin,
  reorderMembersByAdmin,
  subscribeAllMemberRequestsForAdmin,
  updateMemberByAdmin,
  updateMemberRegistrationConfigByAdmin,
} from '../../services/firestoreService';
import type { MemberRecord, MemberRequestRecord } from '../../types';
import {
  findMatchingExistingMembers,
  rankAndFilterMembers,
} from '../../utils/memberSearch';
import { MEMBER_NAME_MAX, normalizeDisplayName } from '../../utils/validation';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { TableSkeleton } from '../../components/ui/LoadingState';
import { EmptyState } from '../../components/ui/EmptyState';

interface AdminMembersPageProps {
  members: MemberRecord[];
  loading: boolean;
}

function formatRequestTime(ms: number | null): string {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export function AdminMembersPage({ members, loading }: AdminMembersPageProps) {
  const { user, memberRegistrationConfig } = useFirebase();

  const [searchQuery, setSearchQuery] = useState('');
  const [originFilter, setOriginFilter] = useState<'all' | 'preset' | 'joined'>(
    'all'
  );
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<string | null>(null);

  // Member join requests & registration toggle state
  const [memberRequests, setMemberRequests] = useState<MemberRequestRecord[]>(
    []
  );
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [isTogglingRegistration, setIsTogglingRegistration] = useState(false);
  const [showProcessedRequests, setShowProcessedRequests] = useState(false);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [editingMember, setEditingMember] = useState<MemberRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    setRequestsLoading(true);
    const unsub = subscribeAllMemberRequestsForAdmin(
      (list) => {
        setMemberRequests(list);
        setRequestsLoading(false);
      },
      () => {
        setRequestsLoading(false);
      }
    );
    return unsub;
  }, []);

  const pendingRequests = useMemo(
    () => memberRequests.filter((r) => r.status === 'pending'),
    [memberRequests]
  );

  const processedRequests = useMemo(
    () => memberRequests.filter((r) => r.status !== 'pending'),
    [memberRequests]
  );

  const isFiltering = searchQuery.trim().length > 0 || originFilter !== 'all';

  const filteredMembers = useMemo(() => {
    const byOrigin = members.filter(
      (member) =>
        originFilter === 'all' ||
        (originFilter === 'preset' ? member.isPreset : !member.isPreset)
    );
    return rankAndFilterMembers(byOrigin, searchQuery, {
      includeMemberId: true,
    });
  }, [members, searchQuery, originFilter]);

  const handleToggleRegistration = async () => {
    if (!user || isTogglingRegistration) return;
    const nextValue = !memberRegistrationConfig.allowNewRequests;
    setIsTogglingRegistration(true);
    setPageNotice(null);
    try {
      await updateMemberRegistrationConfigByAdmin(nextValue, user.uid);
      setPageNotice(
        nextValue
          ? 'Đã bật nhận yêu cầu thêm tên thành viên mới.'
          : 'Đã tạm khóa nhận yêu cầu thêm tên mới (thành viên hiện có vẫn chọn tên và bình chọn bình thường).'
      );
    } catch {
      setPageNotice('Không thể cập nhật cài đặt nhận yêu cầu thêm tên.');
    } finally {
      setIsTogglingRegistration(false);
    }
  };

  const handleApproveRequest = async (req: MemberRequestRecord) => {
    if (!user || busyRequestId) return;
    setBusyRequestId(req.requestId);
    setPageNotice(null);
    try {
      const nextSortOrder =
        members.reduce((max, m) => Math.max(max, m.sortOrder ?? 0), 0) + 1;
      const result = await approveMemberRequestAtomically(
        req.requestId,
        user.uid,
        nextSortOrder
      );
      if (result.status === 'approved') {
        setPageNotice(
          `Đã duyệt và thêm thành viên chính thức “${result.member.displayName}”.`
        );
      } else if (result.status === 'already_processed') {
        setPageNotice(
          `Yêu cầu của “${req.requestedName}” đã được xử lý trước đó (${result.currentStatus === 'approved' ? 'đã duyệt' : 'đã từ chối'}).`
        );
      } else {
        setPageNotice('Không tìm thấy yêu cầu này trên hệ thống.');
      }
    } catch {
      setPageNotice('Không thể duyệt yêu cầu lúc này. Vui lòng thử lại.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleRejectRequest = async (req: MemberRequestRecord) => {
    if (!user || busyRequestId) return;
    setBusyRequestId(req.requestId);
    setPageNotice(null);
    try {
      const status = await rejectMemberRequestByAdmin(req.requestId, user.uid);
      if (status === 'rejected') {
        setPageNotice(`Đã từ chối yêu cầu thêm tên “${req.requestedName}”.`);
      } else if (status === 'already_processed') {
        setPageNotice(
          `Yêu cầu của “${req.requestedName}” đã được xử lý trước đó.`
        );
      } else {
        setPageNotice('Không tìm thấy yêu cầu này trên hệ thống.');
      }
    } catch {
      setPageNotice('Không thể từ chối yêu cầu lúc này. Vui lòng thử lại.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleAddMember = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setAddError(null);
    setIsAdding(true);

    try {
      const result = await createMemberRecord(newName, user.uid);
      if (result.status === 'invalid') {
        setAddError(result.error);
        return;
      }
      if (result.status === 'duplicate') {
        setAddError(
          `Tên “${result.existingMember.displayName}” đã tồn tại trong danh sách.`
        );
        return;
      }
      setNewName('');
      setIsAddModalOpen(false);
      setPageNotice(`Đã thêm thành viên “${result.member.displayName}”.`);
    } catch {
      setAddError('Không thể thêm thành viên lên Firestore.');
    } finally {
      setIsAdding(false);
    }
  };

  const openEditModal = (member: MemberRecord) => {
    setEditingMember(member);
    setEditName(member.displayName);
    setEditActive(member.active);
    setEditError(null);
  };

  const handleUpdateMember = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingMember) return;
    setEditError(null);
    setIsUpdating(true);

    try {
      const result = await updateMemberByAdmin(
        editingMember.memberId,
        {
          displayName: editName,
          active: editActive,
        },
        members
      );
      if (!result.ok) {
        setEditError(result.error);
        return;
      }
      setEditingMember(null);
      setPageNotice(
        `Đã cập nhật thành viên (giữ nguyên mã định danh ${editingMember.memberId}).`
      );
    } catch {
      setEditError('Không thể cập nhật thông tin thành viên.');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleMoveMember = async (index: number, direction: -1 | 1) => {
    if (isFiltering) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= members.length) return;

    const reordered = [...members];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    setBusyMemberId(moved.memberId);
    setPageNotice(null);
    try {
      await reorderMembersByAdmin(reordered);
    } catch {
      setPageNotice('Không thể lưu thứ tự sắp xếp thành viên lên Firestore.');
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleToggleActive = async (member: MemberRecord) => {
    setBusyMemberId(member.memberId);
    setPageNotice(null);
    try {
      await updateMemberByAdmin(
        member.memberId,
        { active: !member.active },
        members
      );
      setPageNotice(
        member.active
          ? `Đã ẩn “${member.displayName}” khỏi màn hình chọn tên (không làm mất dữ liệu lịch sử).`
          : `Đã hiển thị lại “${member.displayName}” trong danh sách chọn tên.`
      );
    } catch {
      setPageNotice('Không thể cập nhật trạng thái ẩn/hiện thành viên.');
    } finally {
      setBusyMemberId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs text-[#5F665D]">
            Dữ liệu trực tiếp từ Cloud Firestore · Đổi tên giữ nguyên memberId ·
            Ẩn thay vì xóa để bảo toàn lịch sử
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
            Thành viên
          </h1>
          <p className="text-sm text-[#5F665D]">
            Duyệt yêu cầu tham gia, thêm thành viên trực tiếp, sắp xếp thứ tự và
            ẩn thành viên mà không làm mất lịch sử bình chọn.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          leftIcon={<Plus className="w-4 h-4" />}
          onClick={() => {
            setNewName('');
            setAddError(null);
            setIsAddModalOpen(true);
          }}
          className="self-start sm:self-auto"
        >
          Thêm thành viên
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

      {/* Join Requests & Registration Toggle Card */}
      <Card padding="md" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#E2DDD0]">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-4 h-4 text-[#2E6B55] shrink-0" />
            <h2 className="text-base font-semibold text-[#232924]">
              Yêu cầu tham gia
            </h2>
            {pendingRequests.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-md bg-[#FBF3E4] border border-[#E8CFA1] text-xs font-semibold text-[#6E460E] tabular-nums">
                {pendingRequests.length} chờ duyệt
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
            <span className="text-xs sm:text-sm text-[#5F665D]">
              Nhận yêu cầu thêm tên mới
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={memberRegistrationConfig.allowNewRequests}
              disabled={isTogglingRegistration}
              onClick={() => void handleToggleRegistration()}
              className={[
                'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50',
                memberRegistrationConfig.allowNewRequests
                  ? 'bg-[#2E6B55] border-[#2E6B55]'
                  : 'bg-[#E2DDD0] border-[#CFC8B6]',
              ].join(' ')}
            >
              <span className="sr-only">
                Bật hoặc tắt nhận yêu cầu thêm tên mới
              </span>
              <span
                className={[
                  'inline-block h-5 w-5 rounded-full bg-white shadow transition-transform',
                  memberRegistrationConfig.allowNewRequests
                    ? 'translate-x-6'
                    : 'translate-x-1',
                ].join(' ')}
              />
            </button>
            <span className="text-xs font-medium text-[#232924] w-14">
              {memberRegistrationConfig.allowNewRequests ? 'Đang mở' : 'Đã tắt'}
            </span>
          </div>
        </div>

        {requestsLoading ? (
          <p className="text-sm text-[#5F665D]">Đang tải yêu cầu...</p>
        ) : pendingRequests.length === 0 ? (
          <p className="text-sm text-[#5F665D]">
            Hiện không có yêu cầu thêm tên nào đang chờ duyệt.
          </p>
        ) : (
          <div className="divide-y divide-[#ECE7DC]">
            {pendingRequests.map((req) => {
              const isBusy = busyRequestId === req.requestId;
              const matches = findMatchingExistingMembers(
                members,
                req.requestedName
              );
              const hasExactMatch = matches.exactMatches.length > 0;
              const hasSimilarMatch = matches.similarMatches.length > 0;

              return (
                <div
                  key={req.requestId}
                  className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold text-[#232924]">
                        {req.requestedName}
                      </span>
                      {req.updatedAtMs && (
                        <span className="inline-flex items-center gap-1 text-xs text-[#5F665D] tabular-nums">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {formatRequestTime(req.updatedAtMs)}
                        </span>
                      )}
                      {req.attemptCount > 1 && (
                        <span className="text-xs text-[#5F665D]">
                          · Lần gửi #{req.attemptCount}
                        </span>
                      )}
                    </div>

                    {hasExactMatch && (
                      <div className="inline-flex items-center gap-1.5 text-xs text-[#6E460E] bg-[#FBF3E4] border border-[#E8CFA1] rounded-md px-2.5 py-1">
                        <AlertTriangle
                          className="w-3.5 h-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          Trùng tên trong danh sách:{' '}
                          <strong>
                            {matches.exactMatches
                              .map((m) =>
                                m.active
                                  ? m.displayName
                                  : `${m.displayName} (đã ẩn)`
                              )
                              .join(', ')}
                          </strong>
                          . Vẫn có thể duyệt nếu là người khác.
                        </span>
                      </div>
                    )}

                    {!hasExactMatch && hasSimilarMatch && (
                      <p className="text-xs text-[#5F665D]">
                        Tên gần giống:{' '}
                        {matches.similarMatches
                          .map((m) => m.displayName)
                          .join(', ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={Boolean(busyRequestId)}
                      isLoading={isBusy}
                      leftIcon={<Check className="w-3.5 h-3.5" />}
                      onClick={() => void handleApproveRequest(req)}
                    >
                      Duyệt
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={Boolean(busyRequestId)}
                      leftIcon={<X className="w-3.5 h-3.5" />}
                      onClick={() => void handleRejectRequest(req)}
                    >
                      Từ chối
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {processedRequests.length > 0 && (
          <div className="pt-2 border-t border-[#ECE7DC]">
            <button
              type="button"
              onClick={() => setShowProcessedRequests((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5F665D] hover:text-[#232924] cursor-pointer py-1"
            >
              {showProcessedRequests ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>
                Lịch sử đã xử lý ({processedRequests.length})
              </span>
            </button>

            {showProcessedRequests && (
              <div className="mt-2 divide-y divide-[#ECE7DC] text-xs">
                {processedRequests.slice(0, 20).map((req) => (
                  <div
                    key={req.requestId}
                    className="py-2 flex items-center justify-between gap-3"
                  >
                    <span className="font-medium text-[#232924] truncate">
                      {req.requestedName}
                    </span>
                    <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                      <span
                        className={
                          req.status === 'approved'
                            ? 'font-medium text-[#2E6B55]'
                            : 'text-[#8C4A3E]'
                        }
                      >
                        {req.status === 'approved' ? 'Đã duyệt' : 'Từ chối'}
                      </span>
                      {req.reviewedAtMs && (
                        <span className="text-[#8C9187]">
                          {formatRequestTime(req.reviewedAtMs)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Official Members Search & Filter */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
        <div className="sm:col-span-7 relative">
          <Input
            id="admin-member-search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Tìm tên, pháp danh (có dấu hoặc không dấu) hoặc memberId..."
            leftIcon={<Search className="w-4 h-4" />}
            aria-label="Tìm kiếm thành viên"
            className={searchQuery.length > 0 ? 'pr-10' : ''}
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Xóa tìm kiếm"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md inline-flex items-center justify-center text-[#5F665D] hover:text-[#232924] hover:bg-[#F3EFE6] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="sm:col-span-5">
          <Select
            id="admin-member-origin"
            value={originFilter}
            onChange={(event) =>
              setOriginFilter(
                event.target.value as 'all' | 'preset' | 'joined'
              )
            }
            aria-label="Lọc nguồn thành viên"
          >
            <option value="all">Tất cả ({members.length})</option>
            <option value="preset">Danh sách khởi tạo ban đầu</option>
            <option value="joined">Thành viên mới thêm</option>
          </Select>
        </div>
      </div>

      {isFiltering && (
        <p className="text-xs text-[#5F665D]">
          Đang bật bộ lọc tìm kiếm — đặt lại về <strong>Tất cả</strong> để sắp
          xếp thứ tự thành viên.
        </p>
      )}

      {loading ? (
        <TableSkeleton rows={6} />
      ) : filteredMembers.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="Không tìm thấy thành viên"
          description="Không có thành viên nào phù hợp với bộ lọc hiện tại."
          actionLabel="Đặt lại bộ lọc"
          onAction={() => {
            setSearchQuery('');
            setOriginFilter('all');
          }}
        />
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F5EE] border-b border-[#E2DDD0] text-xs font-medium text-[#5F665D]">
                  <th className="py-3.5 px-4 whitespace-nowrap w-20">Thứ tự</th>
                  <th className="py-3.5 px-4">Tên hiển thị</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">
                    memberId cố định
                  </th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Nguồn</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Trạng thái</th>
                  <th className="py-3.5 px-5 text-right whitespace-nowrap">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2DDD0] text-sm">
                {filteredMembers.map((member, index) => {
                  const isBusy = busyMemberId === member.memberId;
                  return (
                    <tr
                      key={member.memberId}
                      className={[
                        'hover:bg-[#F7F5EE]/70 transition-colors',
                        !member.active ? 'opacity-70' : '',
                      ].join(' ')}
                    >
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <span className="text-xs text-[#5F665D] tabular-nums w-6">
                            {index + 1}
                          </span>
                          {!isFiltering && (
                            <>
                              <button
                                type="button"
                                disabled={index === 0 || isBusy}
                                onClick={() => handleMoveMember(index, -1)}
                                aria-label={`Đưa ${member.displayName} lên trên`}
                                title="Đưa lên trên"
                                className="p-1.5 rounded-md text-[#5F665D] hover:text-[#232924] hover:bg-[#EAE6D9] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  index === filteredMembers.length - 1 || isBusy
                                }
                                onClick={() => handleMoveMember(index, 1)}
                                aria-label={`Đưa ${member.displayName} xuống dưới`}
                                title="Đưa xuống dưới"
                                className="p-1.5 rounded-md text-[#5F665D] hover:text-[#232924] hover:bg-[#EAE6D9] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4 font-medium text-[#232924]">
                        {member.displayName}
                      </td>
                      <td className="py-4 px-4 font-mono text-xs text-[#5F665D] whitespace-nowrap">
                        {member.memberId}
                      </td>
                      <td className="py-4 px-4 text-xs text-[#5F665D] whitespace-nowrap">
                        {member.isPreset ? 'Khởi tạo ban đầu' : 'Mới thêm'}
                      </td>
                      <td className="py-4 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            member.active
                              ? 'text-[#2E6B55] font-medium'
                              : 'text-[#5F665D]'
                          }
                        >
                          {member.active ? 'Đang hiển thị' : 'Đã ẩn'}
                        </span>
                      </td>
                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            leftIcon={<Pencil className="w-3.5 h-3.5" />}
                            onClick={() => openEditModal(member)}
                          >
                            Sửa
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isBusy}
                            leftIcon={
                              member.active ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )
                            }
                            onClick={() => handleToggleActive(member)}
                          >
                            {member.active ? 'Ẩn' : 'Hiện lại'}
                          </Button>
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

      <Modal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="Thêm thành viên mới"
        subtitle="Tự động chuẩn hóa tên, kiểm tra trùng và cấp memberId cố định trên Firestore."
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setIsAddModalOpen(false)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="add-member-form"
              isLoading={isAdding}
              disabled={!newName.trim()}
            >
              Lưu thành viên
            </Button>
          </>
        }
      >
        <form
          id="add-member-form"
          onSubmit={handleAddMember}
          className="space-y-4"
        >
          <Input
            id="admin-new-member-name"
            label="Tên hiển thị"
            placeholder="Ví dụ: Minh Tâm"
            maxLength={MEMBER_NAME_MAX}
            required
            value={newName}
            onChange={(event) => {
              setNewName(event.target.value);
              setAddError(null);
            }}
            helperText={
              newName.trim()
                ? `Tên sau chuẩn hóa: “${normalizeDisplayName(newName)}”`
                : `Tối đa ${MEMBER_NAME_MAX} ký tự.`
            }
          />
          {addError && (
            <p
              role="alert"
              className="text-xs text-[#232924] bg-[#F7F5EE] border border-[#E2DDD0] rounded-lg px-3.5 py-2.5"
            >
              {addError}
            </p>
          )}
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title="Chỉnh sửa thành viên"
        subtitle={
          editingMember
            ? `memberId cố định (không thay đổi): ${editingMember.memberId}`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setEditingMember(null)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="edit-member-form"
              isLoading={isUpdating}
            >
              Lưu thay đổi
            </Button>
          </>
        }
      >
        <form
          id="edit-member-form"
          onSubmit={handleUpdateMember}
          className="space-y-4"
        >
          <Input
            id="admin-edit-member-name"
            label="Tên hiển thị"
            maxLength={MEMBER_NAME_MAX}
            required
            value={editName}
            onChange={(event) => {
              setEditName(event.target.value);
              setEditError(null);
            }}
            helperText="Đổi tên hiển thị không làm thay đổi memberId và không mất dữ liệu lịch sử."
          />
          <Select
            id="admin-edit-member-status"
            label="Trạng thái hiển thị"
            value={editActive ? 'active' : 'inactive'}
            onChange={(event) => setEditActive(event.target.value === 'active')}
          >
            <option value="active">Đang hiển thị cho thành viên chọn</option>
            <option value="inactive">
              Tạm ẩn khỏi danh sách chọn tên (giữ nguyên lịch sử)
            </option>
          </Select>
          {editError && (
            <p
              role="alert"
              className="text-xs text-[#232924] bg-[#F7F5EE] border border-[#E2DDD0] rounded-lg px-3.5 py-2.5"
            >
              {editError}
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
}
