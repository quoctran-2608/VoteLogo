import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  checkAdminAuthorization,
  ensureInitialDataSeeded,
  subscribeActiveMembers,
  subscribeMemberRegistrationConfig,
  subscribeOwnMemberRequest,
  subscribePublishedProjects,
} from '../services/firestoreService';
import type {
  AdminRecord,
  MemberRecord,
  MemberRegistrationConfig,
  MemberRequestRecord,
  ProjectRecord,
} from '../types';
import { MEMBER_REQUEST_COOLDOWN_SECONDS } from '../utils/memberSearch';

// Active confirmed member for the current tab/session (never auto-selects on fresh visit)
const SESSION_MEMBER_STORAGE_KEY = 'drv_active_session_member_v1';
// Recent device member suggestion (only displayed for explicit user confirmation)
const RECENT_MEMBER_STORAGE_KEY = 'drv_selected_member_v1';
// Guest exhibition browsing state for the current session
const GUEST_EXHIBITION_STORAGE_KEY = 'drv_guest_exhibition_v1';

interface StoredMemberRef {
  memberId: string;
  displayName: string;
}

const DEFAULT_REGISTRATION_CONFIG: MemberRegistrationConfig = {
  allowNewRequests: true,
  cooldownSeconds: MEMBER_REQUEST_COOLDOWN_SECONDS,
  updatedByUid: '',
  updatedAtMs: null,
};

function readMemberRefFromStorage(
  storage: Storage,
  key: string
): StoredMemberRef | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredMemberRef>;
    if (
      typeof parsed.memberId === 'string' &&
      parsed.memberId.length > 0 &&
      typeof parsed.displayName === 'string'
    ) {
      return { memberId: parsed.memberId, displayName: parsed.displayName };
    }
    return null;
  } catch {
    return null;
  }
}

function writeMemberRefToStorage(
  storage: Storage,
  key: string,
  member: MemberRecord | null
): void {
  try {
    if (!member) {
      storage.removeItem(key);
    } else {
      storage.setItem(
        key,
        JSON.stringify({
          memberId: member.memberId,
          displayName: member.displayName,
        })
      );
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts
  }
}

function readGuestExhibitionSession(): boolean {
  try {
    return window.sessionStorage.getItem(GUEST_EXHIBITION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeGuestExhibitionSession(enabled: boolean): void {
  try {
    if (enabled) {
      window.sessionStorage.setItem(GUEST_EXHIBITION_STORAGE_KEY, '1');
    } else {
      window.sessionStorage.removeItem(GUEST_EXHIBITION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isGoogleSignedIn: boolean;
  anonymousAuthError: string | null;
  bootstrapReady: boolean;
  bootstrapError: string | null;

  // Live Firestore member-facing collections
  members: MemberRecord[];
  membersLoading: boolean;
  projects: ProjectRecord[];
  projectsLoading: boolean;

  // Active confirmed participant for current session + recent device hint
  selectedMember: MemberRecord | null;
  recentMember: MemberRecord | null;
  guestExhibitionMode: boolean;
  selectMember: (member: MemberRecord) => void;
  clearSelectedMember: () => void;
  enterGuestExhibitionMode: () => void;

  // Own member join-request status & global registration toggle
  ownMemberRequest: MemberRequestRecord | null;
  memberRegistrationConfig: MemberRegistrationConfig;

  // Admin Google Auth & pre-authorized UID verification
  adminCheckLoading: boolean;
  isAuthorizedAdmin: boolean;
  adminRecord: AdminRecord | null;
  adminAuthError: string | null;
  signInAdminWithGoogle: () => Promise<void>;
  recheckAdminAccess: () => Promise<void>;
  signOutAdmin: () => Promise<void>;
  retryAnonymousAuth: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [anonymousAuthError, setAnonymousAuthError] = useState<string | null>(
    null
  );
  const [bootstrapReady, setBootstrapReady] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);

  const [sessionMemberRef, setSessionMemberRef] =
    useState<StoredMemberRef | null>(() =>
      typeof window !== 'undefined'
        ? readMemberRefFromStorage(
            window.sessionStorage,
            SESSION_MEMBER_STORAGE_KEY
          )
        : null
    );
  const [recentMemberRef, setRecentMemberRef] =
    useState<StoredMemberRef | null>(() =>
      typeof window !== 'undefined'
        ? readMemberRefFromStorage(
            window.localStorage,
            RECENT_MEMBER_STORAGE_KEY
          )
        : null
    );
  const [guestExhibitionMode, setGuestExhibitionMode] = useState<boolean>(() =>
    typeof window !== 'undefined' ? readGuestExhibitionSession() : false
  );

  const [ownMemberRequest, setOwnMemberRequest] =
    useState<MemberRequestRecord | null>(null);
  const [memberRegistrationConfig, setMemberRegistrationConfig] =
    useState<MemberRegistrationConfig>(DEFAULT_REGISTRATION_CONFIG);

  const [adminCheckLoading, setAdminCheckLoading] = useState(false);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [adminRecord, setAdminRecord] = useState<AdminRecord | null>(null);
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);

  const isSigningInGoogleRef = useRef(false);
  const bootstrappedRef = useRef(false);

  const isGoogleSignedIn = Boolean(
    user &&
      !user.isAnonymous &&
      user.providerData.some((p) => p.providerId === 'google.com')
  );

  const triggerSilentAnonymousSignIn = useCallback(async () => {
    if (isSigningInGoogleRef.current) return;
    setAnonymousAuthError(null);
    try {
      await signInAnonymously(auth);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code: unknown }).code)
          : '';
      if (
        code === 'auth/admin-restricted-operation' ||
        code === 'auth/operation-not-allowed'
      ) {
        setAnonymousAuthError('ANONYMOUS_DISABLED');
      } else {
        setAnonymousAuthError(
          error instanceof Error
            ? error.message
            : 'Không thể khởi tạo phiên kết nối Firebase.'
        );
      }
      setAuthReady(true);
      setMembersLoading(false);
      setProjectsLoading(false);
    }
  }, []);

  // 1. Auth state listener + automatic silent Anonymous Auth
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (!firebaseUser) {
        setUser(null);
        setIsAuthorizedAdmin(false);
        setAdminRecord(null);
        void triggerSilentAnonymousSignIn();
        return;
      }

      setUser(firebaseUser);
      setAnonymousAuthError(null);
      setAuthReady(true);
    });

    return unsubscribe;
  }, [triggerSilentAnonymousSignIn]);

  // 2. Verify Admin UID strictly against /admins/{uid} when signed in with Google
  const verifyAdmin = useCallback(async (firebaseUser: User | null) => {
    if (
      !firebaseUser ||
      firebaseUser.isAnonymous ||
      !firebaseUser.providerData.some((p) => p.providerId === 'google.com')
    ) {
      setIsAuthorizedAdmin(false);
      setAdminRecord(null);
      setAdminCheckLoading(false);
      return;
    }

    setAdminCheckLoading(true);
    setAdminAuthError(null);
    try {
      const result = await checkAdminAuthorization(firebaseUser.uid);
      setIsAuthorizedAdmin(result.isAdmin);
      setAdminRecord(result.record);
    } catch (error) {
      setIsAuthorizedAdmin(false);
      setAdminRecord(null);
      setAdminAuthError(
        error instanceof Error
          ? error.message
          : 'Không thể kiểm tra quyền quản trị.'
      );
    } finally {
      setAdminCheckLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    void verifyAdmin(user);
  }, [authReady, user, verifyAdmin]);

  // 3. One-time guarded bootstrap once auth is ready
  useEffect(() => {
    if (!authReady || !user) return;
    if (bootstrappedRef.current) {
      setBootstrapReady(true);
      return;
    }

    let cancelled = false;
    setBootstrapError(null);

    ensureInitialDataSeeded(user.uid)
      .then(() => {
        if (!cancelled) {
          bootstrappedRef.current = true;
          setBootstrapReady(true);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setBootstrapError(
            error instanceof Error
              ? error.message
              : 'Không thể khởi tạo dữ liệu ban đầu trên Firestore.'
          );
          setBootstrapReady(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // 4. Live Firestore subscriptions (members, published projects, own request, registration toggle)
  useEffect(() => {
    if (!authReady || !user || !bootstrapReady) return;

    setMembersLoading(true);
    setProjectsLoading(true);

    const unsubMembers = subscribeActiveMembers(
      (list) => {
        setMembers(list);
        setMembersLoading(false);
      },
      () => {
        setMembersLoading(false);
      }
    );

    const unsubProjects = subscribePublishedProjects(
      (list) => {
        setProjects(list);
        setProjectsLoading(false);
      },
      () => {
        setProjectsLoading(false);
      }
    );

    const unsubConfig = subscribeMemberRegistrationConfig(
      (config) => setMemberRegistrationConfig(config),
      () => setMemberRegistrationConfig(DEFAULT_REGISTRATION_CONFIG)
    );

    const unsubOwnRequest = subscribeOwnMemberRequest(
      user.uid,
      (req) => setOwnMemberRequest(req),
      () => setOwnMemberRequest(null)
    );

    return () => {
      unsubMembers();
      unsubProjects();
      unsubConfig();
      unsubOwnRequest();
    };
  }, [authReady, user, bootstrapReady]);

  // Resolve selectedMember from live Firestore list using fixed memberId
  const selectedMember = useMemo<MemberRecord | null>(() => {
    if (!sessionMemberRef) return null;
    const liveMatch = members.find(
      (m) => m.memberId === sessionMemberRef.memberId
    );
    if (liveMatch) return liveMatch;
    if (membersLoading) {
      return {
        memberId: sessionMemberRef.memberId,
        displayName: sessionMemberRef.displayName,
        normalizedName: sessionMemberRef.displayName.toLowerCase(),
        isPreset: false,
        sortOrder: null,
        active: true,
        createdByUid: '',
        createdAtMs: null,
        updatedAtMs: null,
      };
    }
    return null;
  }, [sessionMemberRef, members, membersLoading]);

  // Resolve recent device suggestion (never auto-selected; only shown for explicit confirmation)
  const recentMember = useMemo<MemberRecord | null>(() => {
    if (!recentMemberRef || membersLoading) return null;
    return (
      members.find((m) => m.memberId === recentMemberRef.memberId) ?? null
    );
  }, [recentMemberRef, members, membersLoading]);

  // Keep stored displayName synced if Admin renamed or hid the member
  useEffect(() => {
    if (!membersLoading && sessionMemberRef) {
      const liveMatch = members.find(
        (m) => m.memberId === sessionMemberRef.memberId
      );
      if (!liveMatch) {
        setSessionMemberRef(null);
        writeMemberRefToStorage(
          window.sessionStorage,
          SESSION_MEMBER_STORAGE_KEY,
          null
        );
      } else if (liveMatch.displayName !== sessionMemberRef.displayName) {
        const updated = {
          memberId: liveMatch.memberId,
          displayName: liveMatch.displayName,
        };
        setSessionMemberRef(updated);
        writeMemberRefToStorage(
          window.sessionStorage,
          SESSION_MEMBER_STORAGE_KEY,
          liveMatch
        );
      }
    }
  }, [members, membersLoading, sessionMemberRef]);

  useEffect(() => {
    if (!membersLoading && recentMemberRef) {
      const liveMatch = members.find(
        (m) => m.memberId === recentMemberRef.memberId
      );
      if (!liveMatch) {
        setRecentMemberRef(null);
        writeMemberRefToStorage(
          window.localStorage,
          RECENT_MEMBER_STORAGE_KEY,
          null
        );
      } else if (liveMatch.displayName !== recentMemberRef.displayName) {
        const updated = {
          memberId: liveMatch.memberId,
          displayName: liveMatch.displayName,
        };
        setRecentMemberRef(updated);
        writeMemberRefToStorage(
          window.localStorage,
          RECENT_MEMBER_STORAGE_KEY,
          liveMatch
        );
      }
    }
  }, [members, membersLoading, recentMemberRef]);

  const selectMember = useCallback((member: MemberRecord) => {
    const ref: StoredMemberRef = {
      memberId: member.memberId,
      displayName: member.displayName,
    };
    setSessionMemberRef(ref);
    setRecentMemberRef(ref);
    setGuestExhibitionMode(false);
    writeMemberRefToStorage(
      window.sessionStorage,
      SESSION_MEMBER_STORAGE_KEY,
      member
    );
    writeMemberRefToStorage(
      window.localStorage,
      RECENT_MEMBER_STORAGE_KEY,
      member
    );
    writeGuestExhibitionSession(false);
  }, []);

  const clearSelectedMember = useCallback(() => {
    setSessionMemberRef(null);
    writeMemberRefToStorage(
      window.sessionStorage,
      SESSION_MEMBER_STORAGE_KEY,
      null
    );
  }, []);

  const enterGuestExhibitionMode = useCallback(() => {
    setSessionMemberRef(null);
    setGuestExhibitionMode(true);
    writeMemberRefToStorage(
      window.sessionStorage,
      SESSION_MEMBER_STORAGE_KEY,
      null
    );
    writeGuestExhibitionSession(true);
  }, []);

  const signInAdminWithGoogle = useCallback(async () => {
    isSigningInGoogleRef.current = true;
    setAdminAuthError(null);
    setAdminCheckLoading(true);
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      await verifyAdmin(credential.user);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setAdminAuthError('Bạn đã đóng cửa sổ đăng nhập Google.');
      } else if (code === 'auth/popup-blocked') {
        setAdminAuthError(
          'Trình duyệt đang chặn cửa sổ đăng nhập Google. Vui lòng cho phép popup và thử lại.'
        );
      } else {
        setAdminAuthError(
          error instanceof Error
            ? error.message
            : 'Đăng nhập Google không thành công.'
        );
      }
      setAdminCheckLoading(false);
    } finally {
      isSigningInGoogleRef.current = false;
    }
  }, [verifyAdmin]);

  const recheckAdminAccess = useCallback(async () => {
    await verifyAdmin(auth.currentUser);
  }, [verifyAdmin]);

  const signOutAdmin = useCallback(async () => {
    setAdminAuthError(null);
    setIsAuthorizedAdmin(false);
    setAdminRecord(null);
    await signOut(auth);
  }, []);

  const value = useMemo<FirebaseContextValue>(
    () => ({
      user,
      authReady,
      isGoogleSignedIn,
      anonymousAuthError,
      bootstrapReady,
      bootstrapError,
      members,
      membersLoading,
      projects,
      projectsLoading,
      selectedMember,
      recentMember,
      guestExhibitionMode,
      selectMember,
      clearSelectedMember,
      enterGuestExhibitionMode,
      ownMemberRequest,
      memberRegistrationConfig,
      adminCheckLoading,
      isAuthorizedAdmin,
      adminRecord,
      adminAuthError,
      signInAdminWithGoogle,
      recheckAdminAccess,
      signOutAdmin,
      retryAnonymousAuth: triggerSilentAnonymousSignIn,
    }),
    [
      user,
      authReady,
      isGoogleSignedIn,
      anonymousAuthError,
      bootstrapReady,
      bootstrapError,
      members,
      membersLoading,
      projects,
      projectsLoading,
      selectedMember,
      recentMember,
      guestExhibitionMode,
      selectMember,
      clearSelectedMember,
      enterGuestExhibitionMode,
      ownMemberRequest,
      memberRegistrationConfig,
      adminCheckLoading,
      isAuthorizedAdmin,
      adminRecord,
      adminAuthError,
      signInAdminWithGoogle,
      recheckAdminAccess,
      signOutAdmin,
      triggerSilentAnonymousSignIn,
    ]
  );

  return (
    <FirebaseContext.Provider value={value}>
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used within FirebaseProvider');
  }
  return ctx;
}
