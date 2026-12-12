import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  ExternalLink,
  RefreshCw,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { FIREBASE_PROJECT_ID } from '../../lib/firebase';
import { createMemberRecord } from '../../services/firestoreService';
import type { AppRoute, MemberRecord } from '../../types';
import { MEMBER_NAME_MAX, normalizeDisplayName } from '../../utils/validation';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadingSpinner } from '../../components/ui/LoadingState';

interface NameSelectionPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function NameSelectionPage({ onNavigate }: NameSelectionPageProps) {
  const {
    user,
    authReady,
    anonymousAuthError,
    retryAnonymousAuth,
    members,
    membersLoading,
    projects,
    selectedMember,
    selectMember,
  } = useFirebase();

  const [query, setQuery] = useState('');
  const [pendingMemberId, setPendingMemberId] = useState<string>(
    selectedMember?.memberId ?? ''
  );

  // New participant self-registration form state
  const [showNewMemberForm, setShowNewMemberForm] = useState(false);
  const [newNameInput, setNewNameInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateMember, setDuplicateMember] = useState<MemberRecord | null>(
    null
  );

  useEffect(() => {
    if (selectedMember) {
      setPendingMemberId(selectedMember.memberId);
    } else if (!pendingMemberId && members.length > 0) {
      setPendingMemberId(members[0].memberId);
    }
  }, [selectedMember, members, pendingMemberId]);

  const filteredMembers = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return members;
    return members.filter(
      (member) =>
        member.displayName.toLowerCase().includes(keyword) ||
        member.normalizedName.includes(keyword)
    );
  }, [members, query]);

  const activeChoice =
    members.find((m) => m.memberId === pendingMemberId) ?? null;

  const handleContinue = () => {
    if (!activeChoice) return;
    selectMember(activeChoice);
    onNavigate({ area: 'member', page: 'projects' });
  };

  const handleCreateAndJoin = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;

    setFormError(null);
    setDuplicateMember(null);
    setIsCreating(true);

    try {
      const result = await createMemberRecord(newNameInput, user.uid);
      if (result.status === 'invalid') {
        setFormError(result.error);
        return;
      }
      if (result.status === 'duplicate') {
        setDuplicateMember(result.existingMember);
        setFormError(
          `Tên “${result.existingMember.displayName}” đã có trong danh sách. Bạn có thể chọn trực tiếp tên này để tham gia ngay.`
        );
        return;
      }

      // Successfully created in Firestore with fixed memberId — join immediately
      selectMember(result.member);
      setNewNameInput('');
      setShowNewMemberForm(false);
      onNavigate({ area: 'member', page: 'projects' });
    } catch {
      setFormError(
        'Không thể lưu tên mới lúc này. Vui lòng kiểm tra kết nối và thử lại.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleSelectDuplicateAndJoin = () => {
    if (!duplicateMember) return;
    selectMember(duplicateMember);
    onNavigate({ area: 'member', page: 'projects' });
  };

  if (anonymousAuthError === 'ANONYMOUS_DISABLED') {
    const providersUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <Card padding="lg" className="space-y-5">
          <div className="text-xs font-medium text-[#536B5D]">
            Cần bật Anonymous Authentication trong Firebase Console
          </div>
          <h1 className="text-2xl font-semibold text-[#262626]">
            Kích hoạt chế độ khách ẩn danh cho thành viên
          </h1>
          <p className="text-sm text-[#73736D] leading-relaxed">
            Để thành viên tham gia bình chọn ngay mà không cần đăng nhập thủ
            công, hãy bật nhà cung cấp <strong>Anonymous</strong> trong Firebase
            Authentication (hoàn toàn miễn phí trên Starter Tier):
          </p>
          <ol className="list-decimal list-inside space-y-2 text-sm text-[#262626]">
            <li>
              Mở trang Authentication Sign-in method của dự án{' '}
              <code className="text-xs bg-[#FAF9F6] border border-[#E5E2DA] px-1.5 py-0.5 rounded">
                {FIREBASE_PROJECT_ID}
              </code>
              .
            </li>
            <li>
              Chọn <strong>Add new provider</strong> → <strong>Anonymous</strong>{' '}
              → bật <strong>Enable</strong> và bấm <strong>Save</strong>.
            </li>
            <li>Quay lại đây và nhấn nút kết nối lại bên dưới.</li>
          </ol>
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <a
              href={providersUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg text-sm font-medium bg-[#536B5D] text-white hover:bg-[#44594D] transition-colors"
            >
              <span>Mở Firebase Authentication</span>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </a>
            <Button
              variant="secondary"
              size="md"
              leftIcon={<RefreshCw className="w-4 h-4" />}
              onClick={() => void retryAnonymousAuth()}
            >
              Thử kết nối lại
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
        {/* Left Editorial Introduction */}
        <div className="lg:col-span-5 lg:pt-4 space-y-6">
          <div className="text-xs font-medium text-[#73736D] tracking-wide">
            Design Review &amp; Voting
          </div>

          <h1 className="text-3xl sm:text-4xl font-semibold text-[#262626] leading-[1.2]">
            Chọn tên để bắt đầu xem và bình chọn thiết kế
          </h1>

          <p className="text-[15px] text-[#73736D] leading-relaxed max-w-md">
            Chọn tên của bạn trong danh sách hoặc tự nhập tên mới để tham gia
            ngay. Trình duyệt sẽ ghi nhớ lựa chọn để bạn không cần chọn lại ở
            lần truy cập sau.
          </p>

          {selectedMember && (
            <div className="pt-4 border-t border-[#E5E2DA] space-y-1">
              <p className="text-xs text-[#73736D]">Đang ghi nhớ trên trình duyệt</p>
              <p className="text-sm font-semibold text-[#536B5D]">
                {selectedMember.displayName}
              </p>
            </div>
          )}

          <div className="pt-4 border-t border-[#E5E2DA] space-y-3">
            <p className="text-xs font-medium text-[#73736D]">
              Dự án đang mở trên hệ thống
            </p>
            {projects.length === 0 ? (
              <p className="text-sm text-[#73736D]">
                Đang đồng bộ danh sách dự án...
              </p>
            ) : (
              <ul className="space-y-2.5">
                {projects.map((project, index) => (
                  <li
                    key={project.projectId}
                    className="flex items-baseline justify-between gap-4 text-sm"
                  >
                    <span className="font-medium text-[#262626]">
                      0{index + 1}. {project.name}
                    </span>
                    <span className="text-xs text-[#73736D] whitespace-nowrap">
                      {project.status === 'open' ? 'Đang mở' : 'Đã đóng'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Right Member Selector Card */}
        <div className="lg:col-span-7 space-y-4">
          <Card padding="lg" className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-[#262626]">
                Danh sách thành viên
              </h2>
              <span className="text-xs text-[#73736D] tabular-nums">
                {membersLoading
                  ? 'Đang tải...'
                  : `${members.length} thành viên`}
              </span>
            </div>

            <Input
              id="member-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm tên của bạn..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Tìm kiếm thành viên"
            />

            {!authReady || membersLoading ? (
              <LoadingSpinner label="Đang tải danh sách thành viên..." />
            ) : filteredMembers.length === 0 ? (
              <EmptyState
                icon={<Users className="w-5 h-5" />}
                title="Không tìm thấy tên phù hợp"
                description="Bạn có thể xóa từ khóa tìm kiếm hoặc tự thêm tên của mình ở mục bên dưới."
                actionLabel="Xóa từ khóa"
                onAction={() => setQuery('')}
              />
            ) : (
              <div
                role="radiogroup"
                aria-label="Chọn tên thành viên"
                className="divide-y divide-[#E5E2DA] border-t border-b border-[#E5E2DA] max-h-[380px] overflow-y-auto px-1"
              >
                {filteredMembers.map((member) => {
                  const isSelected = member.memberId === pendingMemberId;
                  return (
                    <button
                      key={member.memberId}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => setPendingMemberId(member.memberId)}
                      className={[
                        'w-full min-h-[56px] py-3 px-3 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer rounded-lg',
                        isSelected
                          ? 'bg-[#EEF2EF]/85'
                          : 'hover:bg-[#FAF9F6]',
                      ].join(' ')}
                    >
                      <div className="min-w-0">
                        <div className="text-[15px] font-medium text-[#262626] truncate">
                          {member.displayName}
                        </div>
                        <div className="mt-0.5 text-xs text-[#73736D]">
                          {member.isPreset
                            ? 'Thành viên mặc định'
                            : 'Thành viên mới tham gia'}
                        </div>
                      </div>

                      <div
                        className={[
                          'w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors',
                          isSelected
                            ? 'bg-[#536B5D] border-[#536B5D] text-white'
                            : 'border-[#CFCAC0] bg-[#FFFFFF]',
                        ].join(' ')}
                        aria-hidden="true"
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#73736D]">
                {activeChoice
                  ? `Đang chọn: ${activeChoice.displayName}`
                  : 'Chọn một tên trong danh sách để tiếp tục.'}
              </p>
              <Button
                variant="primary"
                size="lg"
                disabled={!activeChoice || membersLoading}
                rightIcon={<ArrowRight className="w-4 h-4" />}
                onClick={handleContinue}
                className="w-full sm:w-auto"
              >
                Vào danh sách dự án
              </Button>
            </div>
          </Card>

          {/* Self-Registration Card for New Participants */}
          <Card padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#262626]">
                  Chưa có tên trong danh sách?
                </h3>
                <p className="text-xs text-[#73736D] mt-0.5">
                  Tự nhập tên của bạn để được cấp mã thành viên cố định và tham
                  gia ngay.
                </p>
              </div>
              <Button
                variant={showNewMemberForm ? 'ghost' : 'secondary'}
                size="sm"
                leftIcon={<UserPlus className="w-4 h-4" />}
                onClick={() => {
                  setShowNewMemberForm((prev) => !prev);
                  setFormError(null);
                  setDuplicateMember(null);
                }}
              >
                {showNewMemberForm ? 'Thu gọn' : 'Nhập tên mới'}
              </Button>
            </div>

            {showNewMemberForm && (
              <form
                onSubmit={handleCreateAndJoin}
                className="pt-3 border-t border-[#E5E2DA] space-y-3"
              >
                <Input
                  id="new-participant-name"
                  label="Tên hiển thị của bạn"
                  placeholder="Ví dụ: Minh Tâm"
                  maxLength={MEMBER_NAME_MAX}
                  value={newNameInput}
                  onChange={(event) => {
                    setNewNameInput(event.target.value);
                    setFormError(null);
                    setDuplicateMember(null);
                  }}
                  helperText={
                    newNameInput.trim()
                      ? `Tên sau chuẩn hóa: “${normalizeDisplayName(newNameInput)}”`
                      : `Tối đa ${MEMBER_NAME_MAX} ký tự, tự động chuẩn hóa khoảng trắng và kiểm tra trùng.`
                  }
                />

                {formError && (
                  <div
                    role="alert"
                    className="rounded-lg bg-[#FAF9F6] border border-[#E5E2DA] px-4 py-3 text-xs text-[#262626] space-y-2.5"
                  >
                    <p className="leading-relaxed">{formError}</p>
                    {duplicateMember && (
                      <Button
                        variant="subtle"
                        size="sm"
                        onClick={handleSelectDuplicateAndJoin}
                      >
                        Chọn “{duplicateMember.displayName}” và tiếp tục
                      </Button>
                    )}
                  </div>
                )}

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    isLoading={isCreating}
                    disabled={!newNameInput.trim() || !user}
                  >
                    Thêm tên &amp; tham gia ngay
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
