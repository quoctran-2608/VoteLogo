import { useCallback, useEffect, useState } from 'react';
import { useFirebase } from './context/FirebaseContext';
import {
  subscribeAllMembersForAdmin,
  subscribeAllProjectsForAdmin,
} from './services/firestoreService';
import type { AppRoute, MemberRecord, ProjectRecord } from './types';
import {
  DEFAULT_PROJECT_SLUG,
  hashToRoute,
  routeToHash,
} from './utils/router';
import { MemberHeader } from './components/layout/MemberHeader';
import { AtmosphericBackdrop } from './components/layout/AtmosphericBackdrop';
import { AdminSidebar } from './components/layout/AdminSidebar';
import { AdminHeader } from './components/layout/AdminHeader';
import { AdminAuthGate } from './components/layout/AdminAuthGate';
import { NameSelectionPage } from './pages/member/NameSelectionPage';
import { ProjectsPage } from './pages/member/ProjectsPage';
import { LogoGalleryPage } from './pages/member/LogoGalleryPage';
import { ResultsPage } from './pages/member/ResultsPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminProjectsPage } from './pages/admin/AdminProjectsPage';
import { AdminResultsFeedbackPage } from './pages/admin/AdminResultsFeedbackPage';
import { AdminMembersPage } from './pages/admin/AdminMembersPage';

const ADMIN_TITLES: Record<
  Extract<AppRoute, { area: 'admin' }>['page'],
  string
> = {
  overview: 'Tổng quan',
  projects: 'Dự án',
  'results-feedback': 'Kết quả và góp ý',
  members: 'Thành viên',
};

function AdminWorkspace({
  route,
  onNavigate,
}: {
  route: Extract<AppRoute, { area: 'admin' }>;
  onNavigate: (nextRoute: AppRoute) => void;
}) {
  const [isAdminSidebarOpen, setIsAdminSidebarOpen] = useState(false);
  const [adminProjects, setAdminProjects] = useState<ProjectRecord[]>([]);
  const [adminMembers, setAdminMembers] = useState<MemberRecord[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [membersLoading, setMembersLoading] = useState(true);

  useEffect(() => {
    const unsubProjects = subscribeAllProjectsForAdmin(
      (list) => {
        setAdminProjects(list);
        setProjectsLoading(false);
      },
      () => setProjectsLoading(false)
    );

    const unsubMembers = subscribeAllMembersForAdmin(
      (list) => {
        setAdminMembers(list);
        setMembersLoading(false);
      },
      () => setMembersLoading(false)
    );

    return () => {
      unsubProjects();
      unsubMembers();
    };
  }, []);

  return (
    <div className="relative min-h-screen text-[#232924] flex overflow-x-clip">
      <AtmosphericBackdrop />
      <AdminSidebar
        currentPage={route.page}
        isMobileOpen={isAdminSidebarOpen}
        onCloseMobile={() => setIsAdminSidebarOpen(false)}
        onNavigate={onNavigate}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <AdminHeader
          sectionTitle={ADMIN_TITLES[route.page]}
          onOpenMobileMenu={() => setIsAdminSidebarOpen(true)}
          onNavigate={onNavigate}
        />

        <main className="flex-1 max-w-6xl w-full min-w-0 mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {route.page === 'overview' && (
            <AdminOverviewPage
              projects={adminProjects}
              members={adminMembers}
              loading={projectsLoading || membersLoading}
              onNavigate={onNavigate}
            />
          )}
          {route.page === 'projects' && (
            <AdminProjectsPage
              projects={adminProjects}
              loading={projectsLoading}
              onNavigate={onNavigate}
            />
          )}
          {route.page === 'results-feedback' && (
            <AdminResultsFeedbackPage
              projects={adminProjects}
              members={adminMembers}
            />
          )}
          {route.page === 'members' && (
            <AdminMembersPage
              members={adminMembers}
              loading={membersLoading}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const {
    authReady,
    membersLoading,
    selectedMember,
    guestExhibitionMode,
    projects,
    isAuthorizedAdmin,
  } = useFirebase();

  const hasMemberAccess = Boolean(selectedMember) || guestExhibitionMode;

  const [route, setRoute] = useState<AppRoute>(() => {
    if (!window.location.hash && hasMemberAccess) {
      return { area: 'member', page: 'projects' };
    }
    return hashToRoute(window.location.hash);
  });

  const [activeProjectSlug, setActiveProjectSlug] =
    useState<string>(DEFAULT_PROJECT_SLUG);

  useEffect(() => {
    if (projects.length > 0 && !projects.some((p) => p.slug === activeProjectSlug)) {
      setActiveProjectSlug(projects[0].slug);
    }
  }, [projects, activeProjectSlug]);

  useEffect(() => {
    const handleHashChange = () => {
      const next = hashToRoute(window.location.hash);
      setRoute(next);
      if (next.area === 'member' && next.page === 'gallery') {
        setActiveProjectSlug(next.projectSlug);
      }
      if (next.area === 'member' && next.page === 'results' && next.projectSlug) {
        setActiveProjectSlug(next.projectSlug);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    const targetHash = routeToHash(nextRoute);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    setRoute(nextRoute);
    if (nextRoute.area === 'member' && nextRoute.page === 'gallery') {
      setActiveProjectSlug(nextRoute.projectSlug);
    }
    if (
      nextRoute.area === 'member' &&
      nextRoute.page === 'results' &&
      nextRoute.projectSlug
    ) {
      setActiveProjectSlug(nextRoute.projectSlug);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Require either an explicitly chosen member identity or guest exhibition mode
  useEffect(() => {
    if (
      authReady &&
      !membersLoading &&
      route.area === 'member' &&
      route.page !== 'select-name' &&
      !hasMemberAccess
    ) {
      navigate({ area: 'member', page: 'select-name' });
    }
  }, [authReady, membersLoading, route, hasMemberAccess, navigate]);

  if (route.area === 'admin') {
    if (!isAuthorizedAdmin) {
      return <AdminAuthGate onNavigate={navigate} />;
    }
    return <AdminWorkspace route={route} onNavigate={navigate} />;
  }

  return (
    <div className="relative min-h-screen text-[#232924] flex flex-col">
      <AtmosphericBackdrop />
      <MemberHeader currentRoute={route} onNavigate={navigate} />

      <main className="flex-1 pb-10">
        {route.page === 'select-name' && (
          <NameSelectionPage onNavigate={navigate} />
        )}
        {route.page === 'projects' && <ProjectsPage onNavigate={navigate} />}
        {route.page === 'gallery' && (
          <LogoGalleryPage
            projectSlug={route.projectSlug}
            onNavigate={navigate}
          />
        )}
        {route.page === 'results' && (
          <ResultsPage
            initialProjectSlug={route.projectSlug ?? activeProjectSlug}
            onNavigate={navigate}
          />
        )}
      </main>
    </div>
  );
}
