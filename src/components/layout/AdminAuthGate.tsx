import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
} from '../../lib/firebase';
import type { AppRoute } from '../../types';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { LoadingSpinner } from '../ui/LoadingState';

interface AdminAuthGateProps {
  onNavigate: (route: AppRoute) => void;
}

export function AdminAuthGate({ onNavigate }: AdminAuthGateProps) {
  const {
    user,
    authReady,
    isGoogleSignedIn,
    adminCheckLoading,
    adminAuthError,
    signInAdminWithGoogle,
    recheckAdminAccess,
    signOutAdmin,
  } = useFirebase();

  const [copiedUid, setCopiedUid] = useState(false);

  const firestoreConsoleUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIRESTORE_DATABASE_ID}/data`;

  const handleCopyUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      // Clipboard blocked in some iframe contexts; UID remains selectable in DOM
    }
  };

  if (!authReady || adminCheckLoading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center px-4">
        <LoadingSpinner label="Đang kiểm tra phiên đăng nhập và quyền quản trị..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#262626] flex flex-col">
      <header className="h-16 border-b border-[#E5E2DA] bg-[#FAF9F6] px-4 sm:px-6 lg:px-8 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate({ area: 'member', page: 'projects' })}
          className="text-base font-semibold text-[#262626] whitespace-nowrap cursor-pointer hover:text-[#536B5D] transition-colors"
        >
          Bình chọn thiết kế
        </button>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<ArrowLeft className="w-4 h-4" />}
          onClick={() => onNavigate({ area: 'member', page: 'projects' })}
        >
          Về khu vực thành viên
        </Button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:py-16">
        {!isGoogleSignedIn ? (
          <Card padding="lg" className="max-w-lg w-full space-y-6">
            <div className="w-11 h-11 rounded-xl bg-[#FAF9F6] border border-[#E5E2DA] flex items-center justify-center text-[#536B5D]">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <div className="text-xs text-[#73736D]">
                Khu vực quản trị · Xác thực Google &amp; UID cấp quyền trước
              </div>
              <h1 className="text-2xl font-semibold text-[#262626]">
                Đăng nhập quản trị viên
              </h1>
              <p className="text-sm text-[#73736D] leading-relaxed">
                Chỉ các tài khoản Google có UID đã được thêm sẵn trong
                collection{' '}
                <code className="text-xs bg-[#FAF9F6] border border-[#E5E2DA] px-1.5 py-0.5 rounded">
                  admins
                </code>{' '}
                trên Firestore mới được truy cập. Hệ thống không tự cấp quyền
                cho người đăng nhập đầu tiên hoặc theo tên thành viên.
              </p>
            </div>

            {adminAuthError && (
              <p
                role="alert"
                className="text-xs text-[#262626] bg-[#FAF9F6] border border-[#E5E2DA] rounded-lg px-4 py-3 leading-relaxed"
              >
                {adminAuthError}
              </p>
            )}

            <div className="space-y-3 pt-1">
              <Button
                variant="primary"
                size="lg"
                fullWidth
                leftIcon={<LogIn className="w-4 h-4" />}
                onClick={() => void signInAdminWithGoogle()}
              >
                Đăng nhập bằng Google
              </Button>
              <Button
                variant="ghost"
                size="md"
                fullWidth
                onClick={() => onNavigate({ area: 'member', page: 'projects' })}
              >
                Quay lại khu vực thành viên
              </Button>
            </div>
          </Card>
        ) : (
          <Card padding="lg" className="max-w-2xl w-full space-y-6">
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl bg-[#FAF9F6] border border-[#E5E2DA] flex items-center justify-center text-[#536B5D] shrink-0">
                <ShieldAlert className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="text-xs text-[#73736D]">
                  Đã đăng nhập Google · Chưa có quyền quản trị
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold text-[#262626]">
                  Tài khoản này chưa nằm trong danh sách Admin
                </h1>
                <p className="text-sm text-[#73736D] leading-relaxed">
                  Tài khoản{' '}
                  <span className="font-medium text-[#262626]">
                    {user?.email ?? 'Google'}
                  </span>{' '}
                  không có bản ghi hợp lệ trong{' '}
                  <code className="text-xs bg-[#FAF9F6] border border-[#E5E2DA] px-1.5 py-0.5 rounded">
                    admins/{'{uid}'}
                  </code>
                  .
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-[#FAF9F6] border border-[#E5E2DA] p-4 space-y-2">
              <div className="text-xs font-medium text-[#73736D]">
                Firebase UID của tài khoản hiện tại
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <code className="text-sm font-mono text-[#262626] break-all select-all">
                  {user?.uid}
                </code>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={
                    copiedUid ? (
                      <Check className="w-4 h-4 text-[#536B5D]" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )
                  }
                  onClick={() => void handleCopyUid()}
                >
                  {copiedUid ? 'Đã sao chép' : 'Sao chép UID'}
                </Button>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E5E2DA] space-y-3">
              <h2 className="text-sm font-semibold text-[#262626]">
                Hướng dẫn cấu hình Admin đầu tiên an toàn (trên Firebase Console)
              </h2>
              <div className="text-xs text-[#73736D] space-y-1">
                <div>
                  Firebase Project ID:{' '}
                  <code className="text-[#262626] font-mono">
                    {FIREBASE_PROJECT_ID}
                  </code>
                </div>
                <div>
                  Firestore Database ID:{' '}
                  <code className="text-[#262626] font-mono">
                    {FIRESTORE_DATABASE_ID}
                  </code>
                </div>
              </div>
              <ol className="list-decimal list-inside space-y-2 text-sm text-[#262626] leading-relaxed">
                <li>
                  Mở Cloud Firestore đúng Project ID và Database ID nêu trên.
                </li>
                <li>
                  Tạo collection tên{' '}
                  <code className="text-xs bg-[#FAF9F6] border border-[#E5E2DA] px-1.5 py-0.5 rounded">
                    admins
                  </code>{' '}
                  và thêm một document mới có{' '}
                  <strong>Document ID bằng đúng UID</strong> vừa sao chép.
                </li>
                <li>
                  Thêm các trường:{' '}
                  <code className="text-xs bg-[#FAF9F6] border border-[#E5E2DA] px-1.5 py-0.5 rounded">
                    uid
                  </code>{' '}
                  (string = UID),{' '}
                  <code className="text-xs bg-[#FAF9F6] border border-[#E5E2DA] px-1.5 py-0.5 rounded">
                    role
                  </code>{' '}
                  (string = <code>admin</code>),{' '}
                  <code className="text-xs bg-[#FAF9F6] border border-[#E5E2DA] px-1.5 py-0.5 rounded">
                    active
                  </code>{' '}
                  (boolean = <code>true</code>).
                </li>
                <li>
                  Lưu lại trên Firebase Console, sau đó nhấn{' '}
                  <strong>Kiểm tra lại quyền Admin</strong> bên dưới.
                </li>
              </ol>
            </div>

            {adminAuthError && (
              <p
                role="alert"
                className="text-xs text-[#262626] bg-[#FAF9F6] border border-[#E5E2DA] rounded-lg px-4 py-3"
              >
                {adminAuthError}
              </p>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  size="md"
                  leftIcon={<RefreshCw className="w-4 h-4" />}
                  onClick={() => void recheckAdminAccess()}
                >
                  Kiểm tra lại quyền Admin
                </Button>
                <a
                  href={firestoreConsoleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium border border-[#E5E2DA] bg-[#FFFFFF] text-[#262626] hover:border-[#CFCAC0] transition-colors"
                >
                  <span>Mở Firestore Console</span>
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
              </div>

              <Button
                variant="ghost"
                size="sm"
                leftIcon={<LogOut className="w-4 h-4" />}
                onClick={() => void signOutAdmin()}
              >
                Đăng xuất Google
              </Button>
            </div>
          </Card>
        )}
      </main>
    </div>
  );
}
