import type { AppRoute } from '../types';

export const DEFAULT_PROJECT_SLUG = 'bang-ha-den-giac-ngo';

export function routeToHash(route: AppRoute): string {
  if (route.area === 'member') {
    switch (route.page) {
      case 'select-name':
        return '#/chon-ten';
      case 'projects':
        return '#/du-an';
      case 'gallery':
        return `#/du-an/${route.projectSlug}`;
      case 'results':
        return route.projectSlug
          ? `#/ket-qua/${route.projectSlug}`
          : '#/ket-qua';
    }
  } else {
    switch (route.page) {
      case 'overview':
        return '#/admin/tong-quan';
      case 'projects':
        return '#/admin/du-an';
      case 'results-feedback':
        return '#/admin/ket-qua';
      case 'members':
        return '#/admin/thanh-vien';
    }
  }
}

export function hashToRoute(hash: string): AppRoute {
  const normalized = hash.replace(/^#/, '').replace(/\/+$/, '') || '/chon-ten';
  const segments = normalized.split('/').filter(Boolean);

  if (segments[0] === 'admin') {
    const sub = segments[1] ?? 'tong-quan';
    if (sub === 'du-an') return { area: 'admin', page: 'projects' };
    if (sub === 'ket-qua') return { area: 'admin', page: 'results-feedback' };
    if (sub === 'thanh-vien') return { area: 'admin', page: 'members' };
    return { area: 'admin', page: 'overview' };
  }

  if (segments[0] === 'du-an') {
    if (segments[1]) {
      return { area: 'member', page: 'gallery', projectSlug: segments[1] };
    }
    return { area: 'member', page: 'projects' };
  }

  if (segments[0] === 'ket-qua') {
    return {
      area: 'member',
      page: 'results',
      projectSlug: segments[1],
    };
  }

  return { area: 'member', page: 'select-name' };
}
