/**
 * STAGE 13 — REAL FIRESTORE EMULATOR & LIVE DASHBOARD VERIFICATION SUITE
 *
 * Run inside Firestore Emulator:
 *   firebase emulators:exec --only firestore --project demo-votelogo-rules-test \
 *     "npx tsx scripts/testStage13LiveDashboard.ts"
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import type {
  BallotRecord,
  LogoOptionRecord,
  MemberRecord,
  ProjectRecord,
  VotingRoundRecord,
} from '../src/types';
import {
  buildAnalyticsViewFromPublished,
  buildPublishedSummarySnapshot,
  buildRoundExportCsv,
  buildRoundExportJson,
} from '../src/utils/exportRoundData';
import {
  buildLiveActivityFeedItems,
  buildOptionLatestActivityMap,
  computeLiveDashboardKpis,
  computeSessionBallotDiff,
  filterLiveActivityFeed,
  formatRelativeTimeVi,
  getOptionVotersFromAnalytics,
  isSameHoChiMinhDay,
  mergeOptionSessionActivity,
  sortMatrixRows,
  type OptionSessionActivity,
} from '../src/utils/liveVotingFeed';
import { computeRoundAnalytics } from '../src/utils/resultsAnalytics';

const PROJECT_ID = 'demo-votelogo-rules-test';
const ADMIN_UID = 'admin_live_tester';
const MEMBER_UID_1 = 'anon_member_1';
const MEMBER_UID_2 = 'anon_member_2';

function makeOption(
  optionId: string,
  code: string,
  conceptName: string,
  sortOrder: number
): LogoOptionRecord {
  return {
    optionId,
    projectId: 'proj-dp',
    roundId: 'rnd_1',
    code,
    conceptName,
    description: '',
    coverImageUrl: `https://res.cloudinary.com/demo/image/upload/${code}.png`,
    coverPublicId: `votelogo/${code}`,
    images: [],
    imageCount: 1,
    imageKeys: [],
    lastImageAddedAtMs: null,
    sortOrder,
    active: true,
    clonedFromOptionId: '',
    createdByUid: ADMIN_UID,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_000_000,
  };
}

function makeMember(
  memberId: string,
  displayName: string,
  sortOrder: number,
  active = true
): MemberRecord {
  return {
    memberId,
    displayName,
    normalizedName: displayName.toLowerCase(),
    active,
    isPreset: true,
    sortOrder,
    createdByUid: ADMIN_UID,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_000_000,
  };
}

function makeProject(
  projectId: string,
  name: string,
  openRoundId: string
): ProjectRecord {
  return {
    projectId,
    slug: projectId,
    name,
    subtitle: '',
    description: '',
    roundLabel: 'Vòng 1',
    status: 'open',
    isPublished: true,
    active: true,
    coverImageUrl: '',
    logoCount: 3,
    sortOrder: 1,
    roundCount: 1,
    openRoundId,
    openRoundName: openRoundId ? 'Vòng 1' : '',
    openRoundMethod: openRoundId ? 'multiple_with_favorite' : '',
    createdByUid: ADMIN_UID,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_000_000,
  };
}

function makeRound(roundId: string, projectId = 'proj-dp'): VotingRoundRecord {
  return {
    roundId,
    projectId,
    roundNumber: 1,
    name: 'Vòng 1',
    instructions: '',
    votingMethod: 'multiple_with_favorite',
    maxSelections: null,
    votingMethodChangedAtMs: 1_700_000_100_000,
    votingMethodHistory: [
      {
        fromMethod: 'single_choice',
        toMethod: 'multiple_with_favorite',
        fromMaxSelections: null,
        toMaxSelections: null,
        changedByUid: ADMIN_UID,
        changedAtMs: 1_700_000_100_000,
      },
    ],
    status: 'open',
    publishMode: 'private',
    hasResponses: true,
    firstBallotMemberId: 'mem_su_tin',
    activeOptionIds: ['opt_a', 'opt_b', 'opt_c'],
    validOptionCount: 3,
    clonedFromRoundId: '',
    lastContentUpdatedAtMs: null,
    deadlineAtMs: null,
    openedAtMs: 1_700_000_000_000,
    closedAtMs: null,
    publishedAtMs: null,
    approval: null,
    createdByUid: ADMIN_UID,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_100_000,
  };
}

function makeBallot(
  partial: Partial<BallotRecord> & { memberId: string; memberName: string }
): BallotRecord {
  return {
    ballotId: partial.ballotId ?? partial.memberId,
    memberId: partial.memberId,
    roundId: partial.roundId ?? 'rnd_1',
    projectId: partial.projectId ?? 'proj-dp',
    memberName: partial.memberName,
    ownerUid: partial.ownerUid ?? MEMBER_UID_1,
    participationState: partial.participationState ?? 'voted',
    votingMethod: partial.votingMethod ?? 'multiple_with_favorite',
    selectedOptionIds: partial.selectedOptionIds ?? [],
    favoriteOptionId: partial.favoriteOptionId ?? '',
    top3Rankings: partial.top3Rankings ?? ['', '', ''],
    noneSelected: partial.participationState === 'none_suitable',
    weight: 1,
    logoComments: partial.logoComments ?? {},
    generalComment: partial.generalComment ?? '',
    submittedAtMs: partial.submittedAtMs ?? 1_700_000_500_000,
    updatedAtMs: partial.updatedAtMs ?? 1_700_000_500_000,
  };
}

function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 5000,
  label = 'condition'
): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out waiting for ${label}`));
        return;
      }
      setTimeout(tick, 25);
    };
    tick();
  });
}

let passed = 0;
async function runTest(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

async function main() {
  console.log('=== STAGE 13 LIVE DASHBOARD & REAL EMULATOR TESTS ===');

  const rules = fs.readFileSync(
    path.resolve(process.cwd(), 'firestore.rules'),
    'utf8'
  );

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });

  try {
    // Seed Firestore Emulator via security-rules-disabled setup
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = serverTimestamp();

      await setDoc(doc(db, 'admins', ADMIN_UID), {
        uid: ADMIN_UID,
        email: 'admin@votelogo.test',
        displayName: 'Admin Test',
        active: true,
        createdAt: now,
      });

      await setDoc(doc(db, 'members', 'mem_su_tin'), {
        memberId: 'mem_su_tin',
        displayName: 'Sư Tín',
        normalizedName: 'sư tín',
        active: true,
        sortOrder: 1,
        createdByUid: ADMIN_UID,
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(doc(db, 'members', 'mem_phap_tang'), {
        memberId: 'mem_phap_tang',
        displayName: 'Thầy Pháp Tăng',
        normalizedName: 'thầy pháp tăng',
        active: true,
        sortOrder: 2,
        createdByUid: ADMIN_UID,
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(doc(db, 'projects', 'proj-dp'), {
        projectId: 'proj-dp',
        slug: 'dao-phat-nay-la-lam',
        name: 'Đạo Phật này lạ lắm',
        subtitle: '',
        description: '',
        roundLabel: 'Vòng 1',
        status: 'open',
        isPublished: true,
        active: true,
        coverImageUrl: '',
        logoCount: 3,
        sortOrder: 1,
        roundCount: 2,
        openRoundId: 'rnd_1',
        openRoundName: 'Vòng 1',
        openRoundMethod: 'multiple_with_favorite',
        createdByUid: ADMIN_UID,
        createdAt: now,
        updatedAt: now,
      });

      for (const rId of ['rnd_1', 'rnd_2']) {
        await setDoc(doc(db, 'projects', 'proj-dp', 'rounds', rId), {
          roundId: rId,
          projectId: 'proj-dp',
          roundNumber: rId === 'rnd_1' ? 1 : 2,
          name: rId === 'rnd_1' ? 'Vòng 1' : 'Vòng 2',
          instructions: '',
          votingMethod: 'multiple_with_favorite',
          maxSelections: null,
          status: rId === 'rnd_1' ? 'open' : 'closed',
          publishMode: 'private',
          hasResponses: true,
          firstBallotMemberId: 'mem_su_tin',
          activeOptionIds: ['opt_a', 'opt_b', 'opt_c'],
          validOptionCount: 3,
          clonedFromRoundId: '',
          lastContentUpdatedAt: null,
          deadlineAt: null,
          openedAt: now,
          closedAt: rId === 'rnd_1' ? null : now,
          publishedAt: null,
          approval: null,
          createdByUid: ADMIN_UID,
          createdAt: now,
          updatedAt: now,
        });

        for (const [idx, [optId, code]] of [
          ['opt_a', 'A'],
          ['opt_b', 'B'],
          ['opt_c', 'C'],
        ].entries()) {
          await setDoc(
            doc(db, 'projects', 'proj-dp', 'rounds', rId, 'options', optId),
            {
              optionId: optId,
              projectId: 'proj-dp',
              roundId: rId,
              code,
              conceptName: `Concept ${code}`,
              description: '',
              coverImageUrl: `https://res.cloudinary.com/demo/image/upload/${code}.png`,
              coverPublicId: `votelogo/${code}`,
              images: [],
              imageCount: 1,
              imageKeys: [],
              lastImageAddedAt: null,
              sortOrder: idx + 1,
              active: true,
              clonedFromOptionId: '',
              createdByUid: ADMIN_UID,
              createdAt: now,
              updatedAt: now,
            }
          );
        }
      }

      // Initial historical ballot in rnd_1 (must NOT be flagged as "new" on initial snapshot)
      await setDoc(
        doc(db, 'projects', 'proj-dp', 'rounds', 'rnd_1', 'ballots', 'mem_su_tin'),
        {
          memberId: 'mem_su_tin',
          roundId: 'rnd_1',
          projectId: 'proj-dp',
          memberName: 'Sư Tín',
          ownerUid: MEMBER_UID_1,
          participationState: 'voted',
          votingMethod: 'single_choice',
          selectedOptionIds: ['opt_a'],
          favoriteOptionId: '',
          top3Rankings: ['', '', ''],
          logoComments: {},
          generalComment: '',
          submittedAt: now,
          updatedAt: now,
        }
      );
    });

    const adminDb = testEnv
      .authenticatedContext(ADMIN_UID, {
        email: 'admin@votelogo.test',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    const memberDb = testEnv.authenticatedContext(MEMBER_UID_2).firestore();
    const guestDb = testEnv.unauthenticatedContext().firestore();

    // ------------------------------------------------------------------
    // TEST 1 & 2: Real Firestore onSnapshot receives NEW ballot & EDITED ballot
    // with exact added/removed option diff & ZERO false "new" on initial load
    // ------------------------------------------------------------------
    await runTest(
      '1-2. Real Emulator onSnapshot receives new ballot, edited ballot, and computes exact added/removed options without flagging initial snapshot',
      async () => {
        const snapshots: BallotRecord[][] = [];
        let baseline: Map<string, BallotRecord> | null = null;
        let optionActivity: Record<string, OptionSessionActivity> = {};
        const observedEvents: Array<{
          memberId: string;
          kind: string;
          added: string[];
          removed: string[];
          favoriteChanged: boolean;
        }> = [];

        const memberNames = new Map([
          ['mem_su_tin', 'Sư Tín'],
          ['mem_phap_tang', 'Thầy Pháp Tăng'],
        ]);

        const ballotsCol = collection(
          adminDb,
          'projects',
          'proj-dp',
          'rounds',
          'rnd_1',
          'ballots'
        );

        const unsub = onSnapshot(ballotsCol, (snap) => {
          const list: BallotRecord[] = snap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            const rawUpdated = raw.updatedAt as
              | { toMillis?: () => number }
              | null
              | undefined;
            const rawSubmitted = raw.submittedAt as
              | { toMillis?: () => number }
              | null
              | undefined;
            return makeBallot({
              memberId: d.id,
              memberName: String(raw.memberName ?? ''),
              ownerUid: String(raw.ownerUid ?? ''),
              participationState:
                raw.participationState as BallotRecord['participationState'],
              votingMethod: raw.votingMethod as BallotRecord['votingMethod'],
              selectedOptionIds: (raw.selectedOptionIds as string[]) ?? [],
              favoriteOptionId: String(raw.favoriteOptionId ?? ''),
              generalComment: String(raw.generalComment ?? ''),
              submittedAtMs: rawSubmitted?.toMillis?.() ?? null,
              updatedAtMs: rawUpdated?.toMillis?.() ?? null,
            });
          });
          snapshots.push(list);

          if (!baseline) {
            baseline = new Map(list.map((b) => [b.memberId, b]));
            return;
          }

          const diff = computeSessionBallotDiff({
            prevBallotsByMember: baseline,
            nextBallots: list,
            roundVotingMethod: 'multiple_with_favorite',
          });
          baseline = new Map(list.map((b) => [b.memberId, b]));
          optionActivity = mergeOptionSessionActivity(
            optionActivity,
            diff,
            memberNames
          );
          for (const ev of diff.events) {
            observedEvents.push({
              memberId: ev.memberId,
              kind: ev.kind,
              added: ev.addedOptionIds,
              removed: ev.removedOptionIds,
              favoriteChanged: ev.favoriteChanged,
            });
          }
        });

        try {
          await waitForCondition(() => snapshots.length >= 1, 5000, 'initial snapshot');
          assert.equal(
            observedEvents.length,
            0,
            'Initial snapshot must NEVER mark existing ballots as new'
          );

          // Member 2 submits a NEW ballot atomically (ballot + participationStatus) selecting [opt_a, opt_b] with favorite opt_b
          {
            const batch = writeBatch(memberDb);
            const ts = serverTimestamp();
            batch.set(
              doc(
                memberDb,
                'projects',
                'proj-dp',
                'rounds',
                'rnd_1',
                'ballots',
                'mem_phap_tang'
              ),
              {
                ballotId: 'rnd_1__mem_phap_tang',
                memberId: 'mem_phap_tang',
                roundId: 'rnd_1',
                projectId: 'proj-dp',
                memberName: 'Thầy Pháp Tăng',
                ownerUid: MEMBER_UID_2,
                participationState: 'voted',
                votingMethod: 'multiple_with_favorite',
                selectedOptionIds: ['opt_a', 'opt_b'],
                favoriteOptionId: 'opt_b',
                top3Rankings: ['', '', ''],
                noneSelected: false,
                weight: 1,
                logoComments: {},
                generalComment: 'Hai mẫu rất rõ nét',
                submittedAt: ts,
                updatedAt: ts,
              }
            );
            batch.set(
              doc(
                memberDb,
                'projects',
                'proj-dp',
                'rounds',
                'rnd_1',
                'participationStatus',
                'mem_phap_tang'
              ),
              {
                memberId: 'mem_phap_tang',
                roundId: 'rnd_1',
                projectId: 'proj-dp',
                memberName: 'Thầy Pháp Tăng',
                status: 'voted',
                sessionOwnerUid: MEMBER_UID_2,
                updatedAt: ts,
              }
            );
            await assertSucceeds(batch.commit());
          }

          await waitForCondition(
            () => observedEvents.length >= 1,
            5000,
            'new ballot event'
          );
          assert.equal(observedEvents[0].memberId, 'mem_phap_tang');
          assert.equal(observedEvents[0].kind, 'new_ballot');
          assert.deepEqual(observedEvents[0].added.sort(), ['opt_a', 'opt_b']);
          assert.deepEqual(observedEvents[0].removed, []);

          // Member 2 EDITS ballot atomically from [opt_a, opt_b] -> [opt_a, opt_c] with favorite opt_c
          {
            const batch = writeBatch(memberDb);
            const ts = serverTimestamp();
            batch.set(
              doc(
                memberDb,
                'projects',
                'proj-dp',
                'rounds',
                'rnd_1',
                'ballots',
                'mem_phap_tang'
              ),
              {
                ballotId: 'rnd_1__mem_phap_tang',
                memberId: 'mem_phap_tang',
                roundId: 'rnd_1',
                projectId: 'proj-dp',
                memberName: 'Thầy Pháp Tăng',
                ownerUid: MEMBER_UID_2,
                participationState: 'voted',
                votingMethod: 'multiple_with_favorite',
                selectedOptionIds: ['opt_a', 'opt_c'],
                favoriteOptionId: 'opt_c',
                top3Rankings: ['', '', ''],
                noneSelected: false,
                weight: 1,
                logoComments: {},
                generalComment: 'Đổi sang mẫu C ưu tiên nhất',
                submittedAt: ts,
                updatedAt: ts,
              }
            );
            batch.set(
              doc(
                memberDb,
                'projects',
                'proj-dp',
                'rounds',
                'rnd_1',
                'participationStatus',
                'mem_phap_tang'
              ),
              {
                memberId: 'mem_phap_tang',
                roundId: 'rnd_1',
                projectId: 'proj-dp',
                memberName: 'Thầy Pháp Tăng',
                status: 'voted',
                sessionOwnerUid: MEMBER_UID_2,
                updatedAt: ts,
              }
            );
            await assertSucceeds(batch.commit());
          }

          await waitForCondition(
            () => observedEvents.length >= 2,
            5000,
            'edited ballot event'
          );
          const editEv = observedEvents[1];
          assert.equal(editEv.memberId, 'mem_phap_tang');
          assert.equal(editEv.kind, 'updated_ballot');
          assert.deepEqual(editEv.added, ['opt_c']);
          assert.deepEqual(editEv.removed, ['opt_b']);
          assert.equal(editEv.favoriteChanged, true);
          // Unchanged option 'opt_a' must NOT appear in added or removed on edit
          assert.ok(!editEv.added.includes('opt_a'));
          assert.ok(!editEv.removed.includes('opt_a'));

          // Session option activity accurately tracks cumulative deltas
          assert.equal(optionActivity['opt_c']?.addedCount, 1);
          assert.equal(optionActivity['opt_b']?.removedCount, 1);
        } finally {
          unsub();
        }
      }
    );

    // ------------------------------------------------------------------
    // TEST 3: Unsubscribe cleanly stops all callbacks & switching rounds leaks 0 stale data
    // ------------------------------------------------------------------
    await runTest(
      '3. Unsubscribe stops updates and switching rounds prevents stale round data leaks',
      async () => {
        let rnd1Count = 0;
        let rnd2Count = 0;
        const rnd1Ref = collection(
          adminDb,
          'projects',
          'proj-dp',
          'rounds',
          'rnd_1',
          'ballots'
        );
        const rnd2Ref = collection(
          adminDb,
          'projects',
          'proj-dp',
          'rounds',
          'rnd_2',
          'ballots'
        );

        const unsub1 = onSnapshot(rnd1Ref, () => {
          rnd1Count += 1;
        });
        await waitForCondition(() => rnd1Count >= 1, 5000, 'rnd1 initial');
        const countBeforeUnsub = rnd1Count;

        // Rapid switch: unsubscribe rnd_1 and subscribe rnd_2
        unsub1();
        const unsub2 = onSnapshot(rnd2Ref, () => {
          rnd2Count += 1;
        });
        await waitForCondition(() => rnd2Count >= 1, 5000, 'rnd2 initial');

        // Mutate rnd_1 after unsubscribing
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(
              ctx.firestore(),
              'projects',
              'proj-dp',
              'rounds',
              'rnd_1',
              'ballots',
              'mem_su_tin'
            ),
            {
              memberId: 'mem_su_tin',
              roundId: 'rnd_1',
              projectId: 'proj-dp',
              memberName: 'Sư Tín',
              ownerUid: MEMBER_UID_1,
              participationState: 'voted',
              votingMethod: 'single_choice',
              selectedOptionIds: ['opt_b'],
              favoriteOptionId: '',
              top3Rankings: ['', '', ''],
              logoComments: {},
              generalComment: 'Cập nhật sau khi hủy đăng ký',
              submittedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }
          );
        });

        await new Promise((r) => setTimeout(r, 250));
        assert.equal(
          rnd1Count,
          countBeforeUnsub,
          'Unsubscribed round 1 listener must not fire after unsubscribe'
        );
        assert.equal(
          rnd2Count,
          1,
          'Round 2 listener must remain completely isolated from Round 1 mutations'
        );
        unsub2();
      }
    );

    // ------------------------------------------------------------------
    // TEST 4: Real Firestore Access Control (Admin vs Member vs Guest)
    // ------------------------------------------------------------------
    await runTest(
      '4. Access control in Emulator: Admin can list ballots; Member & Guest are strictly denied',
      async () => {
        await assertSucceeds(
          getDocs(
            collection(
              adminDb,
              'projects',
              'proj-dp',
              'rounds',
              'rnd_1',
              'ballots'
            )
          )
        );
        await assertFails(
          getDocs(
            collection(
              memberDb,
              'projects',
              'proj-dp',
              'rounds',
              'rnd_1',
              'ballots'
            )
          )
        );
        await assertFails(
          getDocs(
            collection(
              guestDb,
              'projects',
              'proj-dp',
              'rounds',
              'rnd_1',
              'ballots'
            )
          )
        );
      }
    );

    // ------------------------------------------------------------------
    // TEST 5: No duplicate ballot counting + Explicit vs Inferred favorite
    // ------------------------------------------------------------------
    await runTest(
      '5. Deduplicates ballots by memberId and distinguishes explicit vs inferred legacy single_choice favorites',
      () => {
        const round = makeRound('rnd_1');
        const options = [
          makeOption('opt_a', 'A', 'Hoa Sen', 1),
          makeOption('opt_b', 'B', 'Trăng Rằm', 2),
          makeOption('opt_c', 'C', 'Bồ Đề', 3),
        ];
        const members = [
          makeMember('mem_su_tin', 'Sư Tín', 1),
          makeMember('mem_phap_tang', 'Thầy Pháp Tăng', 2),
          makeMember('mem_an', 'Cô An', 3),
          makeMember('mem_binh', 'Chú Bình', 4),
        ];

        const ballots = [
          // Duplicate ballot entries for same memberId — must count only once!
          makeBallot({
            memberId: 'mem_su_tin',
            memberName: 'Sư Tín',
            votingMethod: 'single_choice',
            selectedOptionIds: ['opt_a'],
            favoriteOptionId: '',
            updatedAtMs: 1_700_000_200_000,
          }),
          makeBallot({
            memberId: 'mem_su_tin',
            memberName: 'Sư Tín',
            votingMethod: 'single_choice',
            selectedOptionIds: ['opt_a'],
            favoriteOptionId: '',
            updatedAtMs: 1_700_000_300_000,
          }),
          // Explicit favorite on multiple_with_favorite
          makeBallot({
            memberId: 'mem_phap_tang',
            memberName: 'Thầy Pháp Tăng',
            votingMethod: 'multiple_with_favorite',
            selectedOptionIds: ['opt_a', 'opt_b'],
            favoriteOptionId: 'opt_a',
            updatedAtMs: 1_700_000_400_000,
          }),
          // comment_only must NEVER be counted as a voter or favorite
          makeBallot({
            memberId: 'mem_an',
            memberName: 'Cô An',
            participationState: 'comment_only',
            selectedOptionIds: [],
            generalComment: 'Đề nghị thêm phương án nét mảnh',
            updatedAtMs: 1_700_000_450_000,
          }),
        ];

        const analytics = computeRoundAnalytics({
          round,
          options,
          ballots,
          members,
        });

        assert.equal(analytics.summary.participatedCount, 3);
        assert.equal(analytics.summary.votedCount, 2);
        assert.equal(analytics.summary.commentOnlyCount, 1);
        assert.equal(analytics.summary.notParticipatedCount, 1);

        const optA = analytics.optionsByFixedOrder.find(
          (o) => o.option.optionId === 'opt_a'
        )!;
        assert.equal(optA.supportCount, 2);
        assert.equal(optA.favoriteCount, 2);
        assert.equal(optA.explicitFavoriteCount, 1);
        assert.equal(optA.inferredFavoriteCount, 1);

        const votersA = getOptionVotersFromAnalytics(analytics, 'opt_a');
        assert.equal(votersA.length, 2);
        const phapTangVoter = votersA.find((v) => v.memberId === 'mem_phap_tang')!;
        const suTinVoter = votersA.find((v) => v.memberId === 'mem_su_tin')!;
        assert.equal(phapTangVoter.favoriteSource, 'explicit');
        assert.equal(suTinVoter.favoriteSource, 'inferred_legacy_single');

        const latestMap = buildOptionLatestActivityMap(analytics);
        assert.equal(latestMap['opt_a'].latestVoterUpdatedAtMs, 1_700_000_400_000);
        assert.equal(latestMap['opt_c'].latestVoterUpdatedAtMs, null);
      }
    );

    // ------------------------------------------------------------------
    // TEST 6: Vietnamese diacritic-insensitive search, sorting & KPIs
    // ------------------------------------------------------------------
    await runTest(
      '6. Vietnamese diacritic-insensitive search, feed sorting, matrix sorting & dashboard KPIs',
      () => {
        const project = makeProject('proj_dp', 'Đạo Phật này lạ lắm', 'rnd_1');
        const round = makeRound('rnd_1');
        const options = [
          makeOption('opt_a', 'A', 'Hoa Sen', 1),
          makeOption('opt_b', 'B', 'Trăng Rằm', 2),
        ];
        const members = [
          makeMember('mem_su_tin', 'Sư Tín', 1),
          makeMember('mem_phap_tang', 'Thầy Pháp Tăng', 2),
          makeMember('mem_minh_duc', 'Đức Minh', 3),
        ];
        // Today in Asia/Ho_Chi_Minh: 2026-12-14T08:00:00+07:00
        const nowMs = Date.parse('2026-12-14T08:00:00+07:00');
        const twoMinAgo = nowMs - 2 * 60_000;
        const yesterdayMs = Date.parse('2026-12-13T21:00:00+07:00');

        const ballots = [
          makeBallot({
            memberId: 'mem_su_tin',
            memberName: 'Sư Tín',
            selectedOptionIds: ['opt_a'],
            favoriteOptionId: 'opt_a',
            updatedAtMs: yesterdayMs,
          }),
          makeBallot({
            memberId: 'mem_phap_tang',
            memberName: 'Thầy Pháp Tăng',
            selectedOptionIds: ['opt_b'],
            favoriteOptionId: 'opt_b',
            updatedAtMs: twoMinAgo,
          }),
        ];

        const analytics = computeRoundAnalytics({
          round,
          options,
          ballots,
          members,
        });

        const feed = buildLiveActivityFeedItems([{ project, analytics }]);
        assert.equal(feed.length, 2);
        // Newest first
        assert.equal(feed[0].memberId, 'mem_phap_tang');
        assert.equal(feed[1].memberId, 'mem_su_tin');

        // Diacritic-insensitive search for "phap tang", "su tin", "dao phat", "pa b"
        const matchPhapTang = filterLiveActivityFeed(feed, {
          searchQuery: 'phap tang',
          projectId: 'all',
          roundId: 'all',
          optionId: 'all',
          status: 'all',
        });
        assert.equal(matchPhapTang.length, 1);
        assert.equal(matchPhapTang[0].memberId, 'mem_phap_tang');

        const matchSuTin = filterLiveActivityFeed(feed, {
          searchQuery: 'su tin',
          projectId: 'all',
          roundId: 'all',
          optionId: 'all',
          status: 'all',
        });
        assert.equal(matchSuTin.length, 1);
        assert.equal(matchSuTin[0].memberId, 'mem_su_tin');

        const matchOptionB = filterLiveActivityFeed(feed, {
          searchQuery: '',
          projectId: 'all',
          roundId: 'all',
          optionId: 'opt_b',
          status: 'all',
        });
        assert.equal(matchOptionB.length, 1);
        assert.equal(matchOptionB[0].memberId, 'mem_phap_tang');

        // Relative time & Vietnam timezone day checks
        assert.equal(formatRelativeTimeVi(nowMs - 15_000, nowMs), 'Vừa xong');
        assert.equal(formatRelativeTimeVi(twoMinAgo, nowMs), '2 phút trước');
        assert.equal(
          formatRelativeTimeVi(nowMs - 2 * 3_600_000, nowMs),
          '2 giờ trước'
        );
        assert.ok(
          formatRelativeTimeVi(yesterdayMs, nowMs).startsWith('Hôm qua')
        );
        assert.equal(isSameHoChiMinhDay(twoMinAgo, nowMs), true);
        assert.equal(isSameHoChiMinhDay(yesterdayMs, nowMs), false);

        // KPI accuracy
        const kpis = computeLiveDashboardKpis({
          sources: [{ project, analytics }],
          members,
          nowMs,
        });
        assert.equal(kpis.eligibleActiveMembers, 3);
        assert.equal(kpis.participatedCount, 2);
        assert.equal(kpis.votedCount, 2);
        assert.equal(kpis.notParticipatedCount, 1);
        assert.equal(kpis.updatedTodayBallotCount, 1);

        // Matrix sort by latest_updated puts mem_phap_tang first, mem_minh_duc (not participated) last
        const sortedLatest = sortMatrixRows(
          analytics.matrixRows,
          'latest_updated'
        );
        assert.equal(sortedLatest[0].memberId, 'mem_phap_tang');
        assert.equal(sortedLatest[2].memberId, 'mem_minh_duc');
      }
    );

    // ------------------------------------------------------------------
    // TEST 7: Summary Publish Privacy (Zero member names/comments leaked)
    // ------------------------------------------------------------------
    await runTest(
      '7. Published summary snapshot contains ZERO member names, memberIds, or private comments',
      () => {
        const round = makeRound('rnd_1');
        const options = [makeOption('opt_a', 'A', 'Hoa Sen', 1)];
        const members = [makeMember('mem_secret', 'Thầy Bí Mật', 1)];
        const ballots = [
          makeBallot({
            memberId: 'mem_secret',
            memberName: 'Thầy Bí Mật',
            selectedOptionIds: ['opt_a'],
            favoriteOptionId: 'opt_a',
            generalComment: 'Góp ý riêng tư không được lộ',
          }),
        ];
        const analytics = computeRoundAnalytics({
          round,
          options,
          ballots,
          members,
        });
        const summaryDoc = buildPublishedSummarySnapshot({
          analytics,
          publishMode: 'summary',
          approval: null,
          publishedByUid: ADMIN_UID,
        });

        const rawJson = JSON.stringify(summaryDoc);
        assert.ok(!rawJson.includes('Thầy Bí Mật'));
        assert.ok(!rawJson.includes('mem_secret'));
        assert.ok(!rawJson.includes('Góp ý riêng tư không được lộ'));

        const memberView = buildAnalyticsViewFromPublished({
          round,
          summaryDoc: {
            ...summaryDoc,
            publishedAtMs: Date.now(),
            updatedAtMs: Date.now(),
          },
          detailedDoc: null,
        });
        assert.equal(memberView.matrixRows.length, 0);
        assert.equal(
          getOptionVotersFromAnalytics(memberView, 'opt_a').length,
          0
        );
      }
    );

    // ------------------------------------------------------------------
    // TEST 8: Export CSV & JSON integrity (method history + submittedAtIso + CSV injection)
    // ------------------------------------------------------------------
    await runTest(
      '8. CSV & JSON exports include votingMethodHistory, submittedAtIso, explicit/inferred favorites, and block formula injection',
      () => {
        const project = makeProject('proj_dp', 'Đạo Phật này lạ lắm', 'rnd_1');
        const round = makeRound('rnd_1');
        const options = [makeOption('opt_a', 'A', 'Hoa Sen', 1)];
        const members = [makeMember('mem_su_tin', 'Sư Tín', 1)];
        const ballots = [
          makeBallot({
            memberId: 'mem_su_tin',
            memberName: 'Sư Tín',
            votingMethod: 'single_choice',
            selectedOptionIds: ['opt_a'],
            generalComment: '=SUM(A1:A5)',
            submittedAtMs: 1_700_000_500_000,
            updatedAtMs: 1_700_000_500_000,
          }),
        ];
        const analytics = computeRoundAnalytics({
          round,
          options,
          ballots,
          members,
        });

        const csv = buildRoundExportCsv({ project, analytics });
        assert.ok(csv.includes('Lịch sử mở rộng phương thức'));
        assert.ok(csv.includes("'=SUM(A1:A5)"));

        const json = buildRoundExportJson({ project, analytics });
        assert.equal(json.round.votingMethodHistory.length, 1);
        assert.ok(json.round.votingMethodChangedAtIso !== null);
        assert.ok(json.members[0].submittedAtIso !== null);
        assert.equal(json.options[0].stats.inferredFavoriteCount, 1);
      }
    );

    console.log(`\nALL STAGE 13 TESTS PASSED (${passed}/${passed})!`);
  } finally {
    await testEnv.cleanup();
  }
}

main().catch((err) => {
  console.error('\nSTAGE 13 TEST FAILED:', err);
  process.exit(1);
});
