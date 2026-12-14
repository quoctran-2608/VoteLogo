# Security Specification — Stage 02–08 (Auth, Rounds, Options, Ballots, Published Results & Approval)

## 1. Data Invariants

1. **Default Deny**: Any unmatched Firestore path is denied for both read and write.
2. **Pre-Authorized Admin Only**: `/admins/{adminUid}` can NEVER be created, updated, or deleted via Client SDK. Admin access requires Google Sign-In (`firebase.sign_in_provider == 'google.com'`), `email_verified == true`, and an existing `/admins/{uid}` document with `active == true`.
3. **Server-Side Signed Upload Boundary (`server.ts`)**:
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` live strictly in server-side `process.env` and are NEVER exposed to the browser.
   - `POST /api/cloudinary/sign` verifies the caller's Firebase ID token (RS256 against official Firebase X.509 certificates + `/admins/{uid}` active check), enforces PNG/JPG/WebP, `<= 5 MB`, `< 20` images per option, and `overwrite: "false"`.
4. **One Member — One Round — One Ballot (`/projects/{projectId}/rounds/{roundId}/ballots/{memberId}`)**:
   - Keyed strictly by `memberId` with deterministic `ballotId == "${roundId}__${memberId}"` and equal `weight == 1`. Resubmitting overwrites the existing document rather than creating duplicates.
   - **Session-Scoped Privacy**: `allow get` on `/ballots/{memberId}` is granted ONLY to Admins or to the exact Firebase session that wrote the ballot (`resource != null && existing().ownerUid == request.auth.uid`). `allow list` is Admin-only. Raw ballots are NEVER exposed to members even when results are published.
   - **Separated Participation Status (`/projects/{projectId}/rounds/{roundId}/participationStatus/{memberId}`)**: Stores ONLY `{ memberId, roundId, projectId, memberName, status, sessionOwnerUid, updatedAt }` — ZERO logo choices and ZERO comments.
   - **Blind Overwrite Without Reading Old Ballot**: `allow create, update` on `/ballots/{memberId}` does NOT read `existing()` fields, allowing atomic replacement before round close or server deadline.
5. **Server-Enforced Round State, Server Deadline & Option/Selection Validity**:
   - Ballots require `project.isPublished == true`, `round.status == 'open'`, `round.deadlineAt == null || request.time <= round.deadlineAt`, active member, valid `activeOptionIds`, valid mode limits, and atomic pairing with `participationStatus/{memberId}`.
6. **One-Way Response Lock (`hasResponses: false -> true`)**:
   - Once `round.hasResponses == true`, `votingMethod`, `maxSelections`, `roundNumber`, `validOptionCount`, `activeOptionIds`, and `openedAt` are immutable; new option creation is denied; option updates are limited to `conceptName`, `description`, `updatedAt`.
7. **Separated `publishedResults` Subcollection & Mode-Enforced Privacy (Stage 08)**:
   - Located at `/projects/{projectId}/rounds/{roundId}/publishedResults/{docId}` with strictly bounded document IDs `summary` and `detailed`.
   - **Closed-Round Prerequisite**: `round.publishMode` can ONLY be `'summary'` or `'detailed'` when `round.status == 'closed'`. Open, draft, or cancelled rounds MUST remain `publishMode == 'private'`.
   - **Zero UI-Only Hiding (Split Documents)**:
     - `publishedResults/summary`: Contains ONLY aggregated counts, percentages, points, ranks, and design approval decision — **ZERO member names, ZERO memberIds, ZERO private comments**.
     - `publishedResults/detailed`: Contains member-attributable matrix rows and feedback snapshot — written ONLY when `publishMode == 'detailed'`, and **deleted atomically** whenever Admin switches back to `'summary'` or `'private'`.
   - **Rule-Enforced Read Gates**:
     - `publishMode == 'private'`: Both `summary` and `detailed` return `PERMISSION_DENIED` to non-Admins.
     - `publishMode == 'summary'`: `summary` is readable by signed-in members (on published project + closed round); `detailed` returns `PERMISSION_DENIED` to non-Admins.
     - `publishMode == 'detailed'`: Both `summary` and `detailed` are readable by signed-in members (on published project + closed round); raw `ballots` remains strictly Admin/session-owner only.
   - `allow list` on `publishedResults` is strictly `isAdmin()`.
   - Writes (`create`, `update`, `delete`) on `publishedResults` are strictly `isAdmin()`, validated against `isValidPublishedSummary` / `isValidPublishedDetailed`, and cross-checked atomically via `getAfter(round)` so `round.status == 'closed'` and `round.publishMode` stays synchronized.
8. **Design Approval Integrity**:
   - Stored in `round.approval` (and mirrored into `publishedResults/summary` when published). Admin-only write, strictly schema-validated (`undecided`, `approved`, `revision_requested`), never auto-populated from vote counts.
9. **History Preservation**:
   - `allow delete: if false;` on `/members`, `/projects`, `/rounds`, `/options`, `/ballots`, and `/participationStatus`. Only `publishedResults/detailed` (and `publishedResults/summary` by Admin) may be cleaned up when unpublishing.

## 2. The "Dirty Dozen" Adversarial Payloads (Stage 08 Security Audit)

| # | Attack Vector | Target Path / Endpoint | Expected Result |
| :--- | :--- | :--- | :--- |
| 1 | Member attempting to read `publishedResults/summary` while `round.publishMode == 'private'` | `GET /projects/p1/rounds/r1/publishedResults/summary` | `PERMISSION_DENIED` |
| 2 | Member attempting to read `publishedResults/detailed` while `round.publishMode == 'summary'` | `GET /projects/p1/rounds/r1/publishedResults/detailed` | `PERMISSION_DENIED` |
| 3 | Member attempting to read `publishedResults/summary` or `detailed` while `round.status == 'open'` | `GET /projects/p1/rounds/r1/publishedResults/summary` | `PERMISSION_DENIED` |
| 4 | Member attempting to `LIST` `publishedResults` or `ballots` even when `publishMode == 'detailed'` | `LIST /projects/p1/rounds/r1/publishedResults` or `.../ballots` | `PERMISSION_DENIED` |
| 5 | Admin attempting to set `publishMode: 'summary'` or `'detailed'` on an `'open'` or `'draft'` round | `UPDATE /projects/p1/rounds/r1` (`status: 'open', publishMode: 'summary'`) | `PERMISSION_DENIED` |
| 6 | Non-admin attempting to write or modify `publishedResults/summary`, `publishedResults/detailed`, or `round.approval` | `SET /projects/p1/rounds/r1/publishedResults/summary` | `PERMISSION_DENIED` |
| 7 | Admin writing `publishedResults/detailed` while `round.publishMode` is `'summary'` or `'private'` | `SET /projects/p1/rounds/r1/publishedResults/detailed` | `PERMISSION_DENIED` |
| 8 | Injecting shadow fields (`rawBallots`, `ownerUid`) into `publishedResults/summary` | `SET /projects/p1/rounds/r1/publishedResults/summary` (extra key) | `PERMISSION_DENIED` |
| 9 | Injecting oversized string (`> 2000` chars) or invalid status into `round.approval` | `UPDATE /projects/p1/rounds/r1` (`approval.status: 'auto_approved'`) | `PERMISSION_DENIED` |
| 10 | Session B attempting to read Session A's private ballot for the same `memberId` | `GET /projects/p1/rounds/r1/ballots/mem_su_tin` | `PERMISSION_DENIED` |
| 11 | Submitting a ballot after `round.status == 'closed'` or after server `request.time > round.deadlineAt` | `SET /projects/p1/rounds/r1/ballots/mem_a` | `PERMISSION_DENIED` |
| 12 | Admin mutating `votingMethod`/`activeOptionIds` or adding options after `hasResponses == true` | `UPDATE /projects/p1/rounds/r1` or `CREATE .../options/opt_x` | `PERMISSION_DENIED` |

## 3. Member Registration Approval & Anti-Spam Invariants (Stage 09)

1. **Admin-Only Official Member Creation (`/members/{memberId}`)**:
   - Non-admin users CANNOT create documents in `/members/{memberId}` (only initial one-time preset seeding before `/appConfig/bootstrap_v1` exists is permitted for the 9 allowlisted preset IDs).
   - Pending or rejected requesters and guests have NO active `/members/{memberId}` document, so `canWriteBallot()` rejects any ballot submission with `PERMISSION_DENIED`.
2. **One Request Document Per UID (`/memberRequests/{requestUid}`)**:
   - Keyed strictly by `request.auth.uid` so each Anonymous/Firebase UID can hold at most ONE pending request without collection queries.
   - `allow get`: Only `request.auth.uid == requestUid` or `isAdmin()`. `allow list`: `isAdmin()` only (requesters NEVER read others' requests).
   - `allow create`: Enforces `requestUid == request.auth.uid`, `status == 'pending'`, `attemptCount == 1`, `approvedMemberId == ''`, `reviewedByUid == ''`, `reviewedAt == null`, `2 <= requestedName.size() <= 50`, URL/control-char rejection, server `request.time`, and `isMemberRegistrationOpen()`.
   - `allow update`:
     - **Admin Review**: Only `isAdmin()`, only from `existing().status == 'pending'` -> `'approved' | 'rejected'`; approving MUST atomically create `/members/{approvedMemberId}` (`existsAfter`).
     - **Requester Resubmit**: Only `request.auth.uid == requestUid`, ONLY when `existing().status == 'rejected'`, `attemptCount == existing().attemptCount + 1` (`<= 5`), server cooldown `request.time >= existing().updatedAt + duration.value(60, 's')`, and `isMemberRegistrationOpen()`.
   - `allow delete`: `if false;`.
3. **Database-Enforced Registration Toggle (`/appConfig/member_registration`)**:
   - Readable (`get`) by signed-in users; writable (`create`, `update`) strictly by `isAdmin()`.
   - When `allowNewRequests == false`, both `create` and requester `update` on `/memberRequests/{requestUid}` return `PERMISSION_DENIED` at the Firestore Security Rules layer.

### Additional Adversarial Payloads (Member Requests & Anti-Spam)

| # | Attack Vector | Target Path / Endpoint | Expected Result |
| :--- | :--- | :--- | :--- |
| 13 | Anonymous user attempting to directly create an official member in `/members/{memberId}` | `CREATE /members/mem_fake_123` | `PERMISSION_DENIED` |
| 14 | Anonymous user attempting to self-approve `/memberRequests/{ownUid}` on create or update | `CREATE/UPDATE /memberRequests/{uid}` (`status: 'approved'`) | `PERMISSION_DENIED` |
| 15 | Anonymous user attempting to read or list another UID's request | `GET/LIST /memberRequests/{otherUid}` | `PERMISSION_DENIED` |
| 16 | Anonymous user attempting to create a request under another UID or while `allowNewRequests == false` | `CREATE /memberRequests/{otherUid}` or when closed | `PERMISSION_DENIED` |
| 17 | Anonymous user attempting to resubmit within 60s server cooldown or exceeding 5 attempts | `UPDATE /memberRequests/{uid}` (`attemptCount: 2`, `< 60s`) | `PERMISSION_DENIED` |
| 18 | Unapproved requester or guest attempting to submit a ballot using their UID or non-existent `memberId` | `SET /projects/p1/rounds/r1/ballots/{uid}` | `PERMISSION_DENIED` |

## 4. Selective Option Content Lock Invariants (Stage 10)

1. **Append-Only Supplemental Images After `hasResponses == true`**:
   - Once `round.hasResponses == true`, `allow create` on `/options/{optionId}` remains strictly denied (no brand-new options), and `round.votingMethod`, `round.maxSelections`, `round.activeOptionIds`, `round.validOptionCount`, `option.optionId`, `option.code`, `option.sortOrder`, `option.active`, `option.coverImageUrl`, and `option.coverPublicId` remain strictly immutable.
   - Verified pre-authorized Admins (`isAdmin()`) MAY update an existing option's `conceptName`, `description`, `images`, `imageCount`, `imageKeys`, `lastImageAddedAt`, and `updatedAt` ONLY when:
     - `incoming().images.size() >= existing().images.size()` and `<= 20` (no silent deletion or shrinking of existing images).
     - `incoming().coverImageUrl == existing().coverImageUrl && incoming().coverPublicId == existing().coverPublicId` (core cover design cannot be swapped).
     - All existing `imageKeys` (`"${img.id}:${img.publicId}"`) remain present (`incoming().imageKeys.hasAll(existing().imageKeys)`), preventing silent replacement of previously voted-on images even when reordering or editing captions.
     - When `incoming().images.size() > existing().images.size()` (new image(s) added), `incoming().lastImageAddedAt == request.time` (server timestamp). When image count is unchanged (typo/caption/reorder only), `lastImageAddedAt` remains unchanged.
   - O(1) expression budget: stays well below Firestore's 1,000-expression limit and uses 1 `get()` call on the parent round.
   - Zero extra Firestore writes on member viewing: new-image indicators compare `option.lastImageAddedAt` against existing live `participationStatus.updatedAt`.

### Additional Adversarial Payloads (Selective Option Lock)

| # | Attack Vector | Target Path / Endpoint | Expected Result |
| :--- | :--- | :--- | :--- |
| 19 | Non-admin attempting to append supplemental images or edit captions on an existing option | `UPDATE /projects/p1/rounds/r1/options/opt_a` | `PERMISSION_DENIED` |
| 20 | Admin attempting to delete an existing image or shrink `images.size()` after `hasResponses == true` | `UPDATE /projects/p1/rounds/r1/options/opt_a` (`images.size() < existing`) | `PERMISSION_DENIED` |
| 21 | Admin attempting to swap an existing image key (`imageKeys`), change `coverImageUrl`/`coverPublicId`, or toggle `active`/`sortOrder` after `hasResponses == true` | `UPDATE /projects/p1/rounds/r1/options/opt_a` (mutated cover/key/active) | `PERMISSION_DENIED` |
| 22 | Admin attempting to forge `lastImageAddedAt` (non-`request.time` when adding, or mutating when no image was added) | `UPDATE /projects/p1/rounds/r1/options/opt_a` (forged `lastImageAddedAt`) | `PERMISSION_DENIED` |

## 5. Operation-Separated Rules for Active-Round Evolution (Stage 11)

1. **Separated Display Reorder (`isValidOptionOrderUpdate`)**:
   - Admin may update ONLY `['sortOrder', 'updatedAt']` on `/options/{optionId}` regardless of `round.hasResponses`, with `0 <= sortOrder <= 500` and `updatedAt == request.time`.
   - Avoids re-validating untouched image arrays or reading the parent round, eliminating unnecessary expression/read overhead while making it impossible to alter `optionId`, `code`, `images`, `coverImageUrl`, `active`, or text fields via reorder permission.
2. **Atomic Post-Response New Option Addition (`isValidRoundOptionExpansion`)**:
   - Admin may create a new active, valid (`images.size() >= 1`) option in an `'open'` round even when `hasResponses == true`, atomically paired with expanding `round.activeOptionIds` (strictly monotonic: `incoming().activeOptionIds.hasAll(existing)` and `size == existing.size + 1`), syncing `round.validOptionCount == activeOptionIds.size()`, setting `round.lastContentUpdatedAt == request.time`, and verifying via `existsAfter` + `getAfter` that the newly appended `optionId` actually exists as an active option in that exact round.
   - Removing or replacing any existing `optionId` from `activeOptionIds`, resetting `hasResponses`, or modifying `votingMethod`/`maxSelections` remains strictly `PERMISSION_DENIED`.
3. **Content-Bound Image Preservation (`id|publicId|secureUrl`)**:
   - `imageKeys` binds `${img.id}|${img.publicId}|${img.secureUrl}` (not just ID/publicId) and cross-checks first, midpoint, and last slots in `images` so existing image URLs cannot be silently replaced while keeping old keys.

### Additional Adversarial Payloads (Stage 11)

| # | Attack Vector | Target Path / Endpoint | Expected Result |
| :--- | :--- | :--- | :--- |
| 23 | Admin attempting to piggyback `code`, `active`, or `coverImageUrl` inside a `sortOrder` update after `hasResponses == true` | `UPDATE /projects/p1/rounds/r1/options/opt_a` (`sortOrder` + `active: false`) | `PERMISSION_DENIED` |
| 24 | Admin attempting to remove or replace an existing `optionId` in `round.activeOptionIds` when adding a new option after `hasResponses == true` | `UPDATE /projects/p1/rounds/r1` (drops `opt_a`, adds `opt_u`) | `PERMISSION_DENIED` |
| 25 | Admin attempting to append a phantom `optionId` to `round.activeOptionIds` without creating a valid active option in that round | `UPDATE /projects/p1/rounds/r1` (`activeOptionIds` + phantom ID) | `PERMISSION_DENIED` |
| 26 | Admin attempting to reset `round.hasResponses` from `true` back to `false` or change `votingMethod` during option addition | `UPDATE /projects/p1/rounds/r1` (`hasResponses: false`) | `PERMISSION_DENIED` |

