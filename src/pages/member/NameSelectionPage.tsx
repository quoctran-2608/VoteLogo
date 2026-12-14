import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  RefreshCw,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { auth, FIREBASE_PROJECT_ID } from '../../lib/firebase';
import { submitMemberNameRequest } from '../../services/firestoreService';
import type { AppRoute, MemberRecord } from '../../types';
import {
  findMatchingExistingMembers,
  MEMBER_REQUEST_COOLDOWN_SECONDS,
  MEMBER_REQUEST_MAX_ATTEMPTS,
  MEMBER_REQUEST_NAME_MAX,
  rankAndFilterMembers,
} from '../../utils/memberSearch';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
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
    selectedMember,
    recentMember,
    selectMember,
    enterGuestExhibitionMode,
    ownMemberRequest,
    memberRegistrationConfig,
  } = useFirebase();

  const [searchQuery, setSearchQuery] = useState('');
  const [pendingConfirmMember, setPendingConfirmMember] =
    useState<MemberRecord | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [entryError, setEntryError] = useState<string | null>(null);
  const enteringLockRef = useRef(false);

  // Join-request modal state ("Tôi chưa có tên")
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [requestNameInput, setRequestNameInput] = useState('');
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Client-side instant Vietnamese search (zero Firestore queries while typing)
  // Never auto-selects even when only a single match remains
  const filteredMembers = useMemo(
    () => rankAndFilterMembers(members, searchQuery),
    [members, searchQuery]
  );

  // Resolve official member record if the user's join request was approved
  const approvedOfficialMember = useMemo(() => {
    if (ownMemberRequest?.status !== 'approved') return null;
    if (ownMemberRequest.approvedMemberId) {
      const byId = members.find(
        (m) => m.memberId === ownMemberRequest.approvedMemberId
      );
      if (byId) return byId;
    }
    return (
      members.find(
        (m) =>
          m.displayName.toLowerCase() ===
          ownMemberRequest.requestedName.toLowerCase()
      ) ?? null
    );
  }, [ownMemberRequest, members]);

  // Real-time duplicate/similar name check inside the join-request modal (never auto-merges)
  const matchingExisting = useMemo(
    () => findMatchingExistingMembers(members, requestNameInput),
    [members, requestNameInput]
  );

  // Cooldown countdown when resubmitting after a rejection
  const cooldownRemainingSeconds = useMemo(() => {
    if (
      ownMemberRequest?.status !== 'rejected' ||
      !ownMemberRequest.updatedAtMs
    ) {
      return 0;
    }
    const elapsedSec = Math.floor((nowMs - ownMemberRequest.updatedAtMs) / 1000);
    return Math.max(0, MEMBER_REQUEST_COOLDOWN_SECONDS - elapsedSec);
  }, [ownMemberRequest, nowMs]);

  useEffect(() => {
    if (!isRequestModalOpen || cooldownRemainingSeconds <= 0) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isRequestModalOpen, cooldownRemainingSeconds]);

  // Step 1: Tap a name -> open centered confirmation modal (preserves scroll & search)
  const handleSelectMemberForConfirm = (member: MemberRecord) => {
    if (enteringLockRef.current || membersLoading) return;

    const liveMember = members.find((m) => m.memberId === member.memberId);
    if (!liveMember || !liveMember.active) {
      setEntryError(
        'Tên này hiện không còn trong danh sách đang hoạt động. Vui lòng chọn lại.'
      );
      return;
    }

    setEntryError(null);
    setConfirmError(null);
    setPendingConfirmMember(liveMember);
  };

  const handleCancelConfirm = () => {
    if (isConfirming || enteringLockRef.current) return;
    setPendingConfirmMember(null);
    setConfirmError(null);
  };

  // Step 2: Confirm inside modal -> execute existing selectMember + navigate flow
  const handleConfirmMemberEntry = async () => {
    if (!pendingConfirmMember || enteringLockRef.current || isConfirming) return;

    const liveMember = members.find(
      (m) => m.memberId === pendingConfirmMember.memberId
    );
    if (!liveMember || !liveMember.active) {
      setConfirmError(
        'Tên này hiện không còn trong danh sách đang hoạt động. Vui lòng chọn lại tên khác.'
      );
      return;
    }

    enteringLockRef.current = true;
    setIsConfirming(true);
    setConfirmError(null);

    try {
      if (!authReady) {
        throw new Error('Hệ thống đang kết nối. Vui lòng thử lại sau giây lát.');
      }

      if (!auth.currentUser) {
        await retryAnonymousAuth();
      }

      if (!auth.currentUser) {
        throw new Error(
          'Không thể xác thực phiên làm việc lúc này. Vui lòng thử lại.'
        );
      }

      selectMember(liveMember);
      onNavigate({ area: 'member', page: 'projects' });
    } catch (error) {
      enteringLockRef.current = false;
      setIsConfirming(false);
      setConfirmError(
        error instanceof Error && error.message
          ? error.message
          : 'Không thể xác nhận danh tính lúc này. Vui lòng thử lại.'
      );
    }
  };

  // Guest exhibition mode enters immediately without identity confirmation modal
  const handleEnterExhibition = () => {
    if (enteringLockRef.current) return;
    enteringLockRef.current = true;
    setEntryError(null);
    try {
      enterGuestExhibitionMode();
      onNavigate({ area: 'member', page: 'projects' });
    } catch {
      enteringLockRef.current = false;
      setEntryError('Không thể mở chế độ xem triển lãm lúc này. Vui lòng thử lại.');
    }
  };

  const handleOpenRequestModal = () => {
    if (enteringLockRef.current) return;
    setNowMs(Date.now());
    setRequestError(null);
    // Pre-fill from search box if the user already typed their name
    if (searchQuery.trim() && ownMemberRequest?.status !== 'pending') {
      setRequestNameInput(searchQuery.trim());
    } else if (!requestNameInput && ownMemberRequest?.status === 'rejected') {
      setRequestNameInput(ownMemberRequest.requestedName);
    }
    setIsRequestModalOpen(true);
  };

  const handlePickExistingFromModal = (member: MemberRecord) => {
    setIsRequestModalOpen(false);
    setRequestError(null);
    handleSelectMemberForConfirm(member);
  };

  const handleSubmitJoinRequest = async (event: FormEvent) => {
    event.preventDefault();
    if (!user || isSubmittingRequest) return;

    setRequestError(null);
    setIsSubmittingRequest(true);
    try {
      const result = await submitMemberNameRequest(
        requestNameInput,
        user.uid,
        ownMemberRequest,
        memberRegistrationConfig.allowNewRequests
      );

      if (result.status !== 'submitted') {
        setRequestError(result.error);
        setNowMs(Date.now());
        return;
      }

      setRequestNameInput('');
    } catch {
      setRequestError('Không thể gửi yêu cầu lúc này. Vui lòng thử lại.');
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const showRecentSuggestion = Boolean(recentMember && !selectedMember);

  if (anonymousAuthError === 'ANONYMOUS_DISABLED') {
    const providersUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-12">
        <Card padding="lg" className="space-y-4">
          <h1 className="text-xl font-semibold text-[#232924]">
            Cần bật Anonymous Authentication
          </h1>
          <p className="text-sm text-[#5F665D] leading-relaxed">
            Bật <strong>Anonymous</strong> trong Firebase Authentication của dự
            án{' '}
            <code className="text-xs bg-[#F7F5EE] border border-[#E2DDD0] px-1.5 py-0.5 rounded">
              {FIREBASE_PROJECT_ID}
            </code>
            , rồi thử kết nối lại.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={providersUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium bg-[#2E6B55] text-white hover:bg-[#225341] transition-colors"
            >
              <span>Mở Firebase</span>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </a>
            <Button
              variant="secondary"
              size="md"
              leftIcon={<RefreshCw className="w-4 h-4" />}
              onClick={() => void retryAnonymousAuth()}
            >
              Thử lại
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const isLimitReached =
    ownMemberRequest?.status === 'rejected' &&
    ownMemberRequest.attemptCount >= MEMBER_REQUEST_MAX_ATTEMPTS;

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-7 sm:py-12 space-y-5">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
          Chọn tên của mình
        </h1>
        <p className="text-sm sm:text-base text-[#5F665D]">
          Chạm vào tên để tham gia.
        </p>
      </div>

      {/* Live status strip if the user has a pending or newly approved join request */}
      {ownMemberRequest?.status === 'pending' && (
        <div
          role="status"
          className="rounded-xl border border-[#E8CFA1] bg-[#FBF3E4]/95 px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#633F0D]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-[#8F5D14] shrink-0" aria-hidden="true" />
            <span className="truncate">
              Đang chờ duyệt: <strong>{ownMemberRequest.requestedName}</strong>
            </span>
          </div>
          <button
            type="button"
            disabled={isConfirming}
            onClick={handleEnterExhibition}
            className="text-xs font-semibold text-[#6E460E] hover:underline whitespace-nowrap shrink-0 cursor-pointer min-h-[36px] px-1 disabled:opacity-50"
          >
            Xem triển lãm
          </button>
        </div>
      )}

      {approvedOfficialMember &&
        selectedMember?.memberId !== approvedOfficialMember.memberId && (
          <div
            role="status"
            className="rounded-xl border border-[#B3DBC7] bg-[#EAF5EF]/95 px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#174E39]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2
                className="w-4 h-4 text-[#1F6E50] shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">
                Đã duyệt: <strong>{approvedOfficialMember.displayName}</strong>
              </span>
            </div>
            <button
              type="button"
              disabled={isConfirming}
              onClick={() => handleSelectMemberForConfirm(approvedOfficialMember)}
              className="text-xs font-semibold text-[#1F6E50] hover:underline whitespace-nowrap shrink-0 cursor-pointer min-h-[36px] px-1 disabled:opacity-50"
            >
              Chọn tên này
            </button>
          </div>
        )}

      <Card padding="md" className="space-y-4">
        {/* Inline error feedback if a stale member was tapped */}
        {entryError && (
          <div
            role="alert"
            className="rounded-xl border border-[#F0C6C2] bg-[#FDF2F1] px-3.5 py-3 flex items-start gap-2.5 text-sm text-[#7F241C]"
          >
            <AlertCircle
              className="w-4 h-4 text-[#A63429] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span className="leading-snug">{entryError}</span>
          </div>
        )}

        {/* Recent device member suggestion — opens centered confirmation modal */}
        {showRecentSuggestion && recentMember && (
          <button
            type="button"
            disabled={isConfirming}
            onClick={() => handleSelectMemberForConfirm(recentMember)}
            aria-label={`Chọn tên dùng gần đây ${recentMember.displayName}`}
            className="w-full min-h-[56px] px-4 py-3 rounded-xl bg-[#F4FAF6] border border-[#BFD9CA] hover:border-[#2E6B55] hover:bg-[#EAF5EF] active:scale-[0.99] flex items-center justify-between gap-3 text-left transition-all cursor-pointer disabled:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6B55]"
          >
            <div className="min-w-0">
              <div className="text-xs text-[#2E6B55] font-medium">
                Dùng gần đây
              </div>
              <div className="text-base sm:text-[17px] font-semibold text-[#232924] leading-snug truncate">
                {recentMember.displayName}
              </div>
            </div>
            <ChevronRight
              className="w-5 h-5 text-[#2E6B55] shrink-0"
              aria-hidden="true"
            />
          </button>
        )}

        {/* Fast Vietnamese search input — never autoFocus so mobile keyboard stays closed on open */}
        <div className="relative">
          <span
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5F665D]"
            aria-hidden="true"
          >
            <Search className="w-4 h-4" />
          </span>
          <input
            id="member-identity-search"
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={isConfirming}
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              if (entryError) setEntryError(null);
            }}
            placeholder="Tìm tên hoặc pháp danh..."
            aria-label="Tìm tên hoặc pháp danh"
            className="w-full min-h-[48px] rounded-xl bg-[#FFFFFF] border border-[#E2DDD0] pl-10 pr-11 text-base text-[#232924] placeholder:text-[#8C9187] transition-colors hover:border-[#C8C0AE] focus:border-[#2E6B55] focus:outline-none focus:ring-2 focus:ring-[#2E6B55]/15 disabled:opacity-65"
          />
          {searchQuery.length > 0 && !isConfirming && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Xóa nội dung tìm kiếm"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg inline-flex items-center justify-center text-[#5F665D] hover:text-[#232924] hover:bg-[#F3EFE6] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Official member list — tactile buttons that open the centered confirmation modal */}
        {!authReady || membersLoading ? (
          <LoadingSpinner label="Đang tải danh sách..." />
        ) : filteredMembers.length === 0 ? (
          <div className="py-8 px-4 text-center space-y-3 rounded-xl bg-[#FAF8F2] border border-[#EAE4D7]">
            <p className="text-[15px] font-medium text-[#232924]">
              Không tìm thấy tên phù hợp
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                leftIcon={<UserPlus className="w-4 h-4" />}
                onClick={handleOpenRequestModal}
              >
                Tôi chưa có tên
              </Button>
              {searchQuery.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={() => setSearchQuery('')}
                >
                  Xóa tìm kiếm
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div
            role="list"
            aria-label="Danh sách thành viên"
            className="space-y-2.5 max-h-[420px] sm:max-h-[460px] overflow-y-auto overscroll-contain pr-0.5"
          >
            {filteredMembers.map((member) => {
              const isCurrentSession =
                selectedMember?.memberId === member.memberId;
              return (
                <div key={member.memberId} role="listitem">
                  <button
                    type="button"
                    disabled={isConfirming}
                    onClick={() => handleSelectMemberForConfirm(member)}
                    className={[
                      'w-full min-h-[60px] py-3.5 px-4 flex items-center justify-between gap-3 text-left rounded-xl border transition-all cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6B55] disabled:opacity-65',
                      isCurrentSession
                        ? 'bg-[#F4FAF6] border-[#A7CEB9] hover:border-[#2E6B55] hover:bg-[#EAF3EE]'
                        : 'bg-[#FFFFFF] border-[#E0DACD] hover:border-[#2E6B55] hover:bg-[#F7FAF8] active:bg-[#EAF3EE]',
                    ].join(' ')}
                  >
                    <span className="text-base sm:text-[17px] font-medium text-[#232924] leading-snug break-words">
                      {member.displayName}
                    </span>

                    <span className="inline-flex items-center gap-2 shrink-0">
                      {isCurrentSession && (
                        <span className="text-xs font-medium text-[#2E6B55] whitespace-nowrap">
                          Đang chọn
                        </span>
                      )}
                      <ChevronRight
                        className="w-5 h-5 text-[#7A8177]"
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Secondary Actions (no bottom "Tiếp tục" button) */}
        <div className="pt-3 border-t border-[#ECE7DC] grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={isConfirming}
            leftIcon={<UserPlus className="w-4 h-4" />}
            onClick={handleOpenRequestModal}
            className="w-full"
          >
            Tôi chưa có tên
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="md"
            disabled={isConfirming}
            leftIcon={<Eye className="w-4 h-4" />}
            onClick={handleEnterExhibition}
            className="w-full"
          >
            Chỉ xem triển lãm
          </Button>
        </div>
      </Card>

      {/* ====================================================================
       * CENTERED IDENTITY CONFIRMATION MODAL (Floating overlay)
       * ================================================================== */}
      <Modal
        isOpen={pendingConfirmMember !== null}
        onClose={handleCancelConfirm}
        disableClose={isConfirming}
        title="Xác nhận danh tính"
        size="sm"
        centered
      >
        {pendingConfirmMember && (
          <div className="space-y-5 text-center">
            <div className="space-y-3">
              <p className="text-sm sm:text-[15px] text-[#5F665D]">
                Bạn có phải là
              </p>

              <div className="rounded-xl border border-[#D4E3D9] bg-[#F4FAF6] px-4 py-4">
                <p className="text-2xl sm:text-[26px] font-semibold text-[#232924] leading-snug break-words">
                  {pendingConfirmMember.displayName}
                </p>
              </div>

              <p className="text-sm text-[#5F665D] leading-relaxed">
                Vui lòng kiểm tra đúng tên trước khi tham gia.
              </p>
            </div>

            {confirmError && (
              <div
                role="alert"
                className="rounded-xl border border-[#F0C6C2] bg-[#FDF2F1] px-3.5 py-3 flex items-start gap-2.5 text-left text-sm text-[#7F241C]"
              >
                <AlertCircle
                  className="w-4 h-4 text-[#A63429] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span className="leading-snug">{confirmError}</span>
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                isLoading={isConfirming}
                disabled={isConfirming}
                onClick={() => void handleConfirmMemberEntry()}
              >
                Đúng, vào dự án
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                fullWidth
                disabled={isConfirming}
                onClick={handleCancelConfirm}
              >
                Chọn lại tên
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Join Request Modal ("Tôi chưa có tên") */}
      <Modal
        isOpen={isRequestModalOpen}
        onClose={() => {
          if (!isSubmittingRequest) {
            setIsRequestModalOpen(false);
            setRequestError(null);
          }
        }}
        title="Yêu cầu thêm tên"
        size="md"
        footer={
          ownMemberRequest?.status === 'pending' ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setIsRequestModalOpen(false)}
              >
                Đóng
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                leftIcon={<Eye className="w-4 h-4" />}
                onClick={() => {
                  setIsRequestModalOpen(false);
                  handleEnterExhibition();
                }}
              >
                Chỉ xem triển lãm
              </Button>
            </>
          ) : approvedOfficialMember ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setIsRequestModalOpen(false)}
              >
                Đóng
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={isConfirming}
                rightIcon={<ArrowRight className="w-4 h-4" />}
                onClick={() =>
                  handlePickExistingFromModal(approvedOfficialMember)
                }
              >
                Chọn “{approvedOfficialMember.displayName}”
              </Button>
            </>
          ) : !memberRegistrationConfig.allowNewRequests || isLimitReached ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setIsRequestModalOpen(false)}
              >
                Đóng
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                leftIcon={<Eye className="w-4 h-4" />}
                onClick={() => {
                  setIsRequestModalOpen(false);
                  handleEnterExhibition();
                }}
              >
                Chỉ xem triển lãm
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={isSubmittingRequest}
                onClick={() => {
                  setIsRequestModalOpen(false);
                  setRequestError(null);
                }}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                form="member-join-request-form"
                variant="primary"
                size="md"
                isLoading={isSubmittingRequest}
                disabled={
                  !requestNameInput.trim() ||
                  !user ||
                  cooldownRemainingSeconds > 0
                }
              >
                Gửi yêu cầu
              </Button>
            </>
          )
        }
      >
        {ownMemberRequest?.status === 'pending' ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E8CFA1] bg-[#FBF3E4] px-4 py-3.5 space-y-1.5 text-sm text-[#633F0D]">
              <p className="font-semibold">
                Yêu cầu thêm tên “{ownMemberRequest.requestedName}” đang chờ duyệt
              </p>
              <p className="leading-relaxed">
                Tên sẽ xuất hiện trong danh sách chính thức sau khi Quản trị viên
                xác nhận. Trong lúc chờ, bạn vẫn có thể xem triển lãm các phương
                án logo.
              </p>
            </div>
          </div>
        ) : approvedOfficialMember ? (
          <div className="rounded-xl border border-[#B3DBC7] bg-[#EAF5EF] px-4 py-3.5 space-y-1.5 text-sm text-[#174E39]">
            <p className="font-semibold">
              Tên “{approvedOfficialMember.displayName}” đã được duyệt
            </p>
            <p className="leading-relaxed">
              Bạn có thể vào bình chọn ngay bây giờ.
            </p>
          </div>
        ) : !memberRegistrationConfig.allowNewRequests ? (
          <div className="rounded-xl border border-[#E2DDD0] bg-[#F7F5EE] px-4 py-3.5 text-sm text-[#232924] leading-relaxed">
            Quản trị viên hiện tạm khóa nhận yêu cầu thêm tên mới. Bạn có thể
            chọn tên đã có trong danh sách hoặc xem triển lãm.
          </div>
        ) : isLimitReached ? (
          <div className="rounded-xl border border-[#F0C6C2] bg-[#FDF2F1] px-4 py-3.5 text-sm text-[#7F241C] leading-relaxed">
            Phiên này đã đạt giới hạn gửi yêu cầu thêm tên. Vui lòng liên hệ Quản
            trị viên để được thêm trực tiếp vào danh sách.
          </div>
        ) : (
          <form
            id="member-join-request-form"
            onSubmit={handleSubmitJoinRequest}
            className="space-y-4"
          >
            {ownMemberRequest?.status === 'rejected' && (
              <div className="rounded-xl border border-[#E8CFA1] bg-[#FBF3E4] px-3.5 py-2.5 text-xs sm:text-sm text-[#633F0D] leading-relaxed">
                Yêu cầu trước (“{ownMemberRequest.requestedName}”) chưa được
                duyệt.
                {cooldownRemainingSeconds > 0
                  ? ` Vui lòng đợi ${cooldownRemainingSeconds} giây để gửi lại.`
                  : ' Bạn có thể kiểm tra lại tên và gửi yêu cầu mới.'}
              </div>
            )}

            <Input
              id="join-request-name"
              label="Họ tên hoặc pháp danh"
              placeholder="Ví dụ: Sư Cô Diệu Tâm"
              maxLength={MEMBER_REQUEST_NAME_MAX}
              required
              value={requestNameInput}
              onChange={(event) => {
                setRequestNameInput(event.target.value);
                setRequestError(null);
              }}
              helperText="Tên sẽ được thêm vào danh sách sau khi Quản trị viên duyệt."
            />

            {/* Suggest existing members if name matches or looks similar (never auto-merges) */}
            {(matchingExisting.exactMatches.length > 0 ||
              matchingExisting.similarMatches.length > 0) && (
              <div className="rounded-xl border border-[#E2DDD0] bg-[#F7F5EE] px-3.5 py-3 space-y-2.5">
                <p className="text-xs font-medium text-[#232924]">
                  {matchingExisting.exactMatches.length > 0
                    ? 'Tên này đã có trong danh sách. Nếu là bạn, hãy chọn trực tiếp:'
                    : 'Có tên gần giống trong danh sách:'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    ...matchingExisting.exactMatches,
                    ...matchingExisting.similarMatches,
                  ].map((match) => (
                    <button
                      key={match.memberId}
                      type="button"
                      disabled={isConfirming}
                      onClick={() => handlePickExistingFromModal(match)}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-3 rounded-lg bg-[#FFFFFF] border border-[#D4CEBE] hover:border-[#2E6B55] text-sm font-medium text-[#232924] transition-colors cursor-pointer disabled:opacity-55"
                    >
                      <span>Chọn “{match.displayName}”</span>
                    </button>
                  ))}
                </div>
                {matchingExisting.exactMatches.length > 0 && (
                  <p className="text-xs text-[#5F665D]">
                    Nếu bạn là người khác trùng tên, vẫn có thể gửi yêu cầu để
                    Quản trị viên xác nhận.
                  </p>
                )}
              </div>
            )}

            {requestError && (
              <div
                role="alert"
                className="rounded-xl border border-[#F0C6C2] bg-[#FDF2F1] px-3.5 py-2.5 text-xs sm:text-sm text-[#7F241C] leading-relaxed"
              >
                {requestError}
              </div>
            )}
          </form>
        )}
      </Modal>
    </div>
  );
}
