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
  {
    id: 13,
    name: 'Anonymous user attempting to create an official member directly in /members',
    actor: 'anonymous',
    operation: 'create',
    path: 'members/mem_fake_spam_01',
    payload: {
      memberId: 'mem_fake_spam_01',
      displayName: 'Spam User',
      normalizedName: 'spam user',
      isPreset: false,
      active: true,
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'match /members/{memberId} allow create: only isAdmin() (after bootstrap_v1 exists)',
  },
  {
    id: 14,
    name: 'Anonymous user attempting to self-approve their own memberRequest on create or update',
    actor: 'anonymous',
    operation: 'update',
    path: 'memberRequests/anon_uid_1',
    payload: {
      status: 'approved',
      approvedMemberId: 'mem_req_anon_uid_1_1',
      reviewedByUid: 'anon_uid_1',
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: "match /memberRequests/{requestUid} allow update: Branch 1 requires isAdmin(); Branch 2 forces status == 'pending'",
  },
  {
    id: 15,
    name: 'Anonymous user attempting to read or list other users memberRequests',
    actor: 'anonymous',
    operation: 'list',
    path: 'memberRequests',
    expected: 'PERMISSION_DENIED',
    ruleClause: 'match /memberRequests/{requestUid} allow get: own UID or isAdmin(); allow list: isAdmin()',
  },
  {
    id: 16,
    name: 'Anonymous user submitting memberRequest when Admin turned off allowNewRequests',
    actor: 'anonymous',
    operation: 'create',
    path: 'memberRequests/anon_uid_2',
    payload: {
      requestId: 'anon_uid_2',
      requesterUid: 'anon_uid_2',
      requestedName: 'Minh An',
      status: 'pending',
      attemptCount: 1,
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isMemberRegistrationOpen() checks /appConfig/member_registration.allowNewRequests == true',
  },
  {
    id: 17,
    name: 'Rejected requester attempting to spam-resubmit before 60s server cooldown or with URL payload',
    actor: 'anonymous',
    operation: 'update',
    path: 'memberRequests/anon_uid_3',
    payload: {
      requestedName: 'https://spam.example.com',
      status: 'pending',
      attemptCount: 2,
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: "isValidMemberRequestName() blocks URLs & request.time >= existing().updatedAt + duration.value(60, 's')",
  },
  {
    id: 18,
    name: 'Unapproved pending requester or guest attempting to submit a ballot',
    actor: 'anonymous',
    operation: 'create',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/ballots/anon_uid_1',
    payload: {
      memberId: 'anon_uid_1',
      participationState: 'voted',
      selectedOptionIds: ['opt_a_01'],
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'canWriteBallot() requires get(/members/{memberId}).data.active == true',
  },
  {
    id: 19,
    name: 'Non-admin attempting to append supplemental images or edit captions on an existing logo option',
    actor: 'anonymous',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_a_01',
    payload: {
      images: [{ id: 'img_new', publicId: 'design-review-voting/fake' }],
      imageCount: 1,
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'match /options/{optionId} allow update: requires isAdmin()',
  },
  {
    id: 20,
    name: 'Admin attempting to delete existing images or shrink imageCount after round.hasResponses == true',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_a_01',
    payload: {
      images: [],
      imageCount: 0,
      imageKeys: [],
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isValidSelectiveOptionUpdate() enforces incoming().images.size() >= existing().images.size()',
  },
  {
    id: 21,
    name: 'Admin attempting to swap existing imageKeys, change coverImageUrl/coverPublicId, or hide option after hasResponses == true',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_a_01',
    payload: {
      coverImageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/replaced.png',
      coverPublicId: 'replaced_core_design',
      active: false,
      imageKeys: ['img_replaced:replaced_core_design'],
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isValidSelectiveOptionUpdate() locks coverImageUrl/coverPublicId/active/sortOrder and enforces incoming().imageKeys.hasAll(existing().imageKeys)',
  },
  {
    id: 22,
    name: 'Admin attempting to forge lastImageAddedAt when adding images or mutate lastImageAddedAt without adding images',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_a_01',
    payload: {
      conceptName: 'Sửa chính tả',
      lastImageAddedAt: '1999-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isValidSelectiveOptionUpdate() enforces lastImageAddedAt == request.time iff images.size() > existing().images.size(), else unchanged',
  },
  {
    id: 23,
    name: 'Admin attempting to piggyback locked fields (active, coverImageUrl, code) onto a sortOrder reorder update',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01/options/opt_a_01',
    payload: {
      sortOrder: 3,
      active: false,
      code: 'Z',
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isValidOptionOrderUpdate() strictly requires affectedKeys().hasOnly(["sortOrder", "updatedAt"])',
  },
  {
    id: 24,
    name: 'Admin attempting to drop or replace an existing optionId in round.activeOptionIds after hasResponses == true',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01',
    payload: {
      activeOptionIds: ['opt_b_02', 'opt_new_21'],
      validOptionCount: 2,
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isValidRoundOptionExpansion() enforces incoming().activeOptionIds.hasAll(existing) and size == existing.size + 1',
  },
  {
    id: 25,
    name: 'Admin attempting to append a phantom optionId to round.activeOptionIds without creating a valid active option in the round',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01',
    payload: {
      activeOptionIds: ['opt_a_01', 'opt_b_02', 'opt_phantom_99'],
      validOptionCount: 3,
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'isValidRoundOptionExpansion() verifies existsAfter & getAfter on options/{addedId} with active == true && images.size() >= 1',
  },
  {
    id: 26,
    name: 'Admin attempting to reset round.hasResponses from true back to false or change votingMethod',
    actor: 'admin_google',
    operation: 'update',
    path: 'projects/bang-ha-den-giac-ngo/rounds/round_01',
    payload: {
      hasResponses: false,
      votingMethod: 'single_choice',
    },
    expected: 'PERMISSION_DENIED',
    ruleClause: 'match /rounds/{roundId} allow update: safeHasResponses(incoming()) == safeHasResponses(existing()) & votingMethod immutable when hasResponses',
  },
];


