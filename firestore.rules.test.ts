/**
 * Security Rules Verification Suite (Dirty Dozen — Stage 02, 03 & 04)
 *
 * Documents mandatory adversarial test cases covering:
 * - Pre-authorized Admin enforcement & PII isolation
 * - Immutable memberId & option code, no-delete history preservation on members, projects, rounds, and options
 * - Atomic single-open-round-per-project invariant via getAfter()
 * - Blocking opening a voting round without valid logo options (validOptionCount >= 1)
 * - Blocking Base64 data URIs, > 5 MB images, > 20 images/option, and non-admin option writes
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  actor: 'unauthenticated' | 'anonymous' | 'unverified_google' | 'admin_google';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
  ruleClause: string;
}

export const DIRTY_DOZEN_SECURITY_CASES: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read of members',
    actor: 'unauthenticated',
    operation: 'get',
    path: 'members/mem_su_phu',
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isSignedIn()',
  },
  {
    id: 2,
    name: 'Client self-escalation to /admins/{uid}',
    actor: 'anonymous',
    operation: 'create',
    path: 'admins/attacker_uid',
    payload: { uid: 'attacker_uid', role: 'admin', active: true },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'match /admins/{adminUid} allow create: if false',
  },
  {
    id: 3,
    name: 'Admin attempting to open a voting round with 0 valid logo options',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01',
    payload: { status: 'open', validOptionCount: 0 },
    expected: 'PERMISSION_DENIED',
    ruleClause: "isValidVotingRound: data.status != 'open' || data.validOptionCount >= 1",
  },
  {
    id: 4,
    name: 'Admin attempting to open a 2nd round without closing the 1st open round atomically',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_02',
    payload: { status: 'open', validOptionCount: 3 },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isProjectOpenRoundPointerConsistent(projectId) & getAfter(project).openRoundId == roundId',
  },
  {
    id: 5,
    name: 'Admin mutating project.openRoundId without atomically opening target round',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo',
    payload: { openRoundId: 'round_draft_only' },
    expected: 'PERMISSION_DENIED',
    ruleClause: "isProjectOpenRoundPointerConsistent: getAfter(.../rounds/nextOpenId).data.status == 'open'",
  },
  {
    id: 6,
    name: 'Admin attempting to hard-delete a project, member, round, or logo option',
    actor: 'admin_google',
    operation: 'delete',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_a_01',
    expected: 'PERMISSION_DENIED',
    ruleClause: 'allow delete: if false on /projects, /members, /rounds, and /options',
  },
  {
    id: 7,
    name: 'Admin attempting to alter immutable memberId or immutable option code (A -> Z)',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_a_01',
    payload: { code: 'Z' },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'incoming().code == existing().code',
  },
  {
    id: 8,
    name: 'Regular member attempting to read options inside a draft or cancelled voting round',
    actor: 'anonymous',
    operation: 'get',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_draft/options/opt_a_01',
    expected: 'PERMISSION_DENIED',
    ruleClause: "isParentRoundPublic: status in ['open', 'closed'] && isParentProjectPublished(projectId)",
  },
  {
    id: 9,
    name: 'Base64 data URI injection into option image secureUrl',
    actor: 'admin_google',
    operation: 'create',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_b64',
    payload: {
      coverImageUrl: 'data:image/png;base64,iVBORw0KGgo=',
      images: [{ secureUrl: 'data:image/png;base64,iVBORw0KGgo=', bytes: 1200, format: 'png' }],
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: "isValidHttpsUrl(url): url.matches('^https://.+$')",
  },
  {
    id: 10,
    name: 'Oversized image (> 5 MB) or > 20 images stored on a logo option',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_a_01',
    payload: {
      images: [{ secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/huge.png', bytes: 6291456, format: 'png' }],
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isValidOptionImageMap: img.bytes <= 5242880 && areAllOptionImagesValid: imgs.size() <= 20',
  },
  {
    id: 11,
    name: 'Regular anonymous member attempting to create or edit a logo option',
    actor: 'anonymous',
    operation: 'create',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_spoof',
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isAdmin() (Google verified + /admins/{uid} active)',
  },
  {
    id: 12,
    name: 'Admin archiving a project while a voting round is still open',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo',
    payload: { status: 'archived', active: false, openRoundId: 'round_01' },
    expected: 'PERMISSION_DENIED',
    ruleClause: "isValidProject: data.status != 'archived' || data.openRoundId == ''",
  },
];
