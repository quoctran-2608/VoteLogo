import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import {
  createMemberRecord,
  reorderMembersByAdmin,
  updateMemberByAdmin,
} from '../../services/firestoreService';
import type { MemberRecord } from '../../types';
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

export function AdminMembersPage({ members, loading }: AdminMembersPageProps) {
  const { user } = useFirebase();

  const [searchQuery, setSearchQuery] = useState('');
  const [originFilter, setOriginFilter] = useState<'all' | 'preset' | 'joined'>(
    'all'
  );
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<string | null>(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [editingMember, setEditingMember] = useState<MemberRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const isFiltering = searchQuery.trim().length > 0 || originFilter !== 'all';

  const filteredMembers = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    return members.filter((member) => {
      const matchesOrigin =
        originFilter === 'all' ||
        (originFilter === 'preset' ? member.isPreset : !member.isPreset);
      const matchesKeyword =
        !keyword ||
        member.displayName.toLowerCase().includes(keyword) ||
        member.memberId.toLowerCase().includes(keyword);
      return matchesOrigin && matchesKeyword;
    });
  }, [members, searchQuery, originFilter]);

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
          <div className="text-xs text-[#73736D]">
            Dữ liệu trực tiếp từ Cloud Firestore · Đổi tên giữ nguyên memberId ·
            Ẩn thay vì xóa để bảo toàn lịch sử
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#262626]">
            Thành viên
          </h1>
          <p className="text-sm text-[#73736D]">
            Thêm, sửa tên, sắp xếp thứ tự hiển thị và ẩn thành viên mà không làm
            mất lịch sử bình chọn.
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
          className="text-sm text-[#262626] bg-[#EEF2EF] border-[#536B5D]/30"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="leading-relaxed">{pageNotice}</p>
            <button
              type="button"
              onClick={() => setPageNotice(null)}
              className="text-xs font-medium text-[#536B5D] hover:underline shrink-0 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
        <div className="sm:col-span-7">
          <Input
            id="admin-member-search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Tìm theo tên hiển thị hoặc memberId..."
            leftIcon={<Search className="w-4 h-4" />}
            aria-label="Tìm kiếm thành viên"
          />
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
        <p className="text-xs text-[#73736D]">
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
                <tr className="bg-[#FAF9F6] border-b border-[#E5E2DA] text-xs font-medium text-[#73736D]">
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
              <tbody className="divide-y divide-[#E5E2DA] text-sm">
                {filteredMembers.map((member, index) => {
                  const isBusy = busyMemberId === member.memberId;
                  return (
                    <tr
                      key={member.memberId}
                      className={[
                        'hover:bg-[#FAF9F6]/70 transition-colors',
                        !member.active ? 'opacity-70' : '',
                      ].join(' ')}
                    >
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <span className="text-xs text-[#73736D] tabular-nums w-6">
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
                                className="p-1.5 rounded-md text-[#73736D] hover:text-[#262626] hover:bg-[#EFECE5] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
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
                                className="p-1.5 rounded-md text-[#73736D] hover:text-[#262626] hover:bg-[#EFECE5] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4 font-medium text-[#262626]">
                        {member.displayName}
                      </td>
                      <td className="py-4 px-4 font-mono text-xs text-[#73736D] whitespace-nowrap">
                        {member.memberId}
                      </td>
                      <td className="py-4 px-4 text-xs text-[#73736D] whitespace-nowrap">
                        {member.isPreset ? 'Khởi tạo ban đầu' : 'Mới thêm'}
                      </td>
                      <td className="py-4 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            member.active
                              ? 'text-[#536B5D] font-medium'
                              : 'text-[#73736D]'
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
              className="text-xs text-[#262626] bg-[#FAF9F6] border border-[#E5E2DA] rounded-lg px-3.5 py-2.5"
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
              className="text-xs text-[#262626] bg-[#FAF9F6] border border-[#E5E2DA] rounded-lg px-3.5 py-2.5"
            >
              {editError}
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
}
