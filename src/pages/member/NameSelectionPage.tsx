import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  ExternalLink,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { FIREBASE_PROJECT_ID } from '../../lib/firebase';
import { createMemberRecord } from '../../services/firestoreService';
import type { AppRoute, MemberRecord } from '../../types';
import { MEMBER_NAME_MAX } from '../../utils/validation';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { LoadingSpinner } from '../../components/ui/LoadingState';

const OTHER_OPTION_VALUE = '__other__';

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
    selectMember,
  } = useFirebase();

  // Never auto-select the first member; pre-highlight only if already chosen earlier
  const [selectedChoice, setSelectedChoice] = useState<string>(
    selectedMember?.memberId ?? ''
  );
  const [newNameInput, setNewNameInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateMember, setDuplicateMember] = useState<MemberRecord | null>(
    null
  );

  useEffect(() => {
    if (selectedMember && selectedChoice === '') {
      setSelectedChoice(selectedMember.memberId);
    }
  }, [selectedMember, selectedChoice]);

  const isOtherSelected = selectedChoice === OTHER_OPTION_VALUE;
  const activeMember = isOtherSelected
    ? null
    : members.find((m) => m.memberId === selectedChoice) ?? null;

  const canContinue = isOtherSelected
    ? Boolean(newNameInput.trim() && user && !isSubmitting)
    : Boolean(activeMember && !membersLoading && !isSubmitting);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canContinue) return;

    if (!isOtherSelected) {
      if (!activeMember) return;
      selectMember(activeMember);
      onNavigate({ area: 'member', page: 'projects' });
      return;
    }

    if (!user) return;
    setFormError(null);
    setDuplicateMember(null);
    setIsSubmitting(true);

    try {
      const result = await createMemberRecord(newNameInput, user.uid);
      if (result.status === 'invalid') {
        setFormError(result.error);
        return;
      }
      if (result.status === 'duplicate') {
        setDuplicateMember(result.existingMember);
        setFormError(
          `Tên “${result.existingMember.displayName}” đã có trong danh sách.`
        );
        return;
      }

      selectMember(result.member);
      setNewNameInput('');
      onNavigate({ area: 'member', page: 'projects' });
    } catch {
      setFormError('Không thể lưu tên mới. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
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
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-12">
        <Card padding="lg" className="space-y-4">
          <h1 className="text-xl font-semibold text-[#262626]">
            Cần bật Anonymous Authentication
          </h1>
          <p className="text-sm text-[#73736D] leading-relaxed">
            Bật <strong>Anonymous</strong> trong Firebase Authentication của dự
            án{' '}
            <code className="text-xs bg-[#FAF9F6] border border-[#E5E2DA] px-1.5 py-0.5 rounded">
              {FIREBASE_PROJECT_ID}
            </code>
            , rồi thử kết nối lại.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={providersUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium bg-[#536B5D] text-white hover:bg-[#44594D] transition-colors"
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

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-8 sm:py-14 space-y-6">
      <h1 className="text-2xl sm:text-3xl font-semibold text-[#262626]">
        Chọn tên của mình
      </h1>

      <form onSubmit={handleSubmit}>
        <Card padding="md" className="space-y-4">
          {!authReady || membersLoading ? (
            <LoadingSpinner label="Đang tải danh sách..." />
          ) : (
            <div
              role="radiogroup"
              aria-label="Chọn tên của mình"
              className="divide-y divide-[#E5E2DA]"
            >
              {members.map((member) => {
                const isSelected = selectedChoice === member.memberId;
                return (
                  <button
                    key={member.memberId}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => {
                      setSelectedChoice(member.memberId);
                      setFormError(null);
                      setDuplicateMember(null);
                    }}
                    className={[
                      'w-full min-h-[52px] py-3 px-3 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer rounded-lg',
                      isSelected ? 'bg-[#EEF2EF]' : 'hover:bg-[#FAF9F6]',
                    ].join(' ')}
                  >
                    <span className="text-[15px] font-medium text-[#262626] truncate">
                      {member.displayName}
                    </span>

                    <span
                      className={[
                        'w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors',
                        isSelected
                          ? 'bg-[#536B5D] border-[#536B5D] text-white'
                          : 'border-[#CFCAC0] bg-[#FFFFFF]',
                      ].join(' ')}
                      aria-hidden="true"
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })}

              {/* "Tên khác" inline option */}
              <div className="pt-1">
                <button
                  type="button"
                  role="radio"
                  aria-checked={isOtherSelected}
                  onClick={() => {
                    setSelectedChoice(OTHER_OPTION_VALUE);
                    setFormError(null);
                    setDuplicateMember(null);
                  }}
                  className={[
                    'w-full min-h-[52px] py-3 px-3 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer rounded-lg',
                    isOtherSelected ? 'bg-[#EEF2EF]' : 'hover:bg-[#FAF9F6]',
                  ].join(' ')}
                >
                  <span className="inline-flex items-center gap-2 text-[15px] font-medium text-[#536B5D]">
                    <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Tên khác</span>
                  </span>

                  <span
                    className={[
                      'w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors',
                      isOtherSelected
                        ? 'bg-[#536B5D] border-[#536B5D] text-white'
                        : 'border-[#CFCAC0] bg-[#FFFFFF]',
                    ].join(' ')}
                    aria-hidden="true"
                  >
                    {isOtherSelected && <Check className="w-3.5 h-3.5" />}
                  </span>
                </button>

                {isOtherSelected && (
                  <div className="px-3 pt-3 pb-1 space-y-3">
                    <Input
                      id="new-participant-name"
                      autoFocus
                      placeholder="Nhập tên của bạn"
                      aria-label="Nhập tên của bạn"
                      maxLength={MEMBER_NAME_MAX}
                      value={newNameInput}
                      onChange={(event) => {
                        setNewNameInput(event.target.value);
                        setFormError(null);
                        setDuplicateMember(null);
                      }}
                    />

                    {formError && (
                      <div
                        role="alert"
                        className="rounded-lg bg-[#FAF9F6] border border-[#E5E2DA] px-3.5 py-2.5 text-xs text-[#262626] space-y-2"
                      >
                        <p>{formError}</p>
                        {duplicateMember && (
                          <Button
                            variant="subtle"
                            size="sm"
                            onClick={handleSelectDuplicateAndJoin}
                          >
                            Chọn “{duplicateMember.displayName}”
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isSubmitting}
              disabled={!canContinue}
              rightIcon={<ArrowRight className="w-4 h-4" />}
              className="w-full"
            >
              Tiếp tục
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
}
