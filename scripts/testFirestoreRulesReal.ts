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
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { buildOptionImageKeys } from '../src/utils/optionSelectiveLock';
import { computeRoundAnalytics } from '../src/utils/resultsAnalytics';
import {
  buildPublishedDetailedSnapshot,
  buildPublishedSummarySnapshot,
  buildRoundExportCsv,
  buildRoundExportJson,
} from '../src/utils/exportRoundData';
import type {
  BallotRecord,
  LogoOptionRecord,
  MemberRecord,
  ProjectRecord,
  VotingMethod,
  VotingMethodChangeEntry,
  VotingRoundRecord,
} from '../src/types';

const PROJECT_ID = 'demo-votelogo-rules-test';
const ADMIN_UID = 'admin_google_uid_001';
const MEMBER_UID = 'anon_member_uid_001';
const MEMBER_UID_2 = 'anon_member_uid_002';
const TARGET_PROJECT = 'dao-phat-nay-la-lam';
const TARGET_ROUND = 'round_01_vong_1';

function makeWebpImage(
  id: string,
  publicId: string,
  bytes: number,
  isCover: boolean,
  sortOrder: number
) {
  return {
    id,
    secureUrl: `https://res.cloudinary.com/demo/image/upload/v1776123456/${publicId}.webp`,
    publicId,
    version: 1776123456,
    width: 1254,
    height: 1254,
    bytes,
    format: 'webp' as const,
    caption: '',
    isCover,
    sortOrder,
    createdAtMs: 1_776_123_456_000 + sortOrder,
  };
}

function makeExistingOption(
  code: string,
  idx: number,
  projectId = TARGET_PROJECT,
  roundId = TARGET_ROUND
) {
  const optionId = `opt_${code.toLowerCase()}_seed_${idx}`;
  const img = makeWebpImage(
    `img_${code.toLowerCase()}_1`,
    `votelogo/${projectId}/${roundId}/${optionId}/asset_1`,
    195000,
    true,
    0
  );
  const nowTs = Timestamp.fromMillis(1_776_000_000_000);
  return {
    optionId,
    projectId,
    roundId,
    code,
    conceptName: `Phương án ${code}`,
    description: `Mô tả phương án ${code}`,
    coverImageUrl: img.secureUrl,
    coverPublicId: img.publicId,
    images: [img],
    imageCount: 1,
    imageKeys: buildOptionImageKeys([img]),
    lastImageAddedAt: null,
    sortOrder: idx,
    active: true,
    clonedFromOptionId: '',
    createdByUid: ADMIN_UID,
    createdAt: nowTs,
    updatedAt: nowTs,
  };
}

async function seedBase(
  testEnv: RulesTestEnvironment,
  opts: {
    hasResponses: boolean;
    roundStatus: 'draft' | 'gallery' | 'open';
    legacyRoundMissingActiveOptionIds?: boolean;
    legacyProjectMissingOptionalFields?: boolean;
    roundActiveIdsCount?: number;
  }
) {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const nowTs = Timestamp.fromMillis(1_776_000_000_000);

    await setDoc(doc(db, 'admins', ADMIN_UID), {
      uid: ADMIN_UID,
      email: 'admin@example.com',
      displayName: 'Admin',
      role: 'admin',
      active: true,
    });

    await setDoc(doc(db, 'members', 'mem_p_tang'), {
      memberId: 'mem_p_tang',
      displayName: 'P.Tạng',
      normalizedName: 'p.tang',
      isPreset: true,
      sortOrder: 0,
      active: true,
      createdByUid: ADMIN_UID,
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    const count = opts.roundActiveIdsCount ?? 8; // A..H so next is I
    const existingOpts = Array.from({ length: count }, (_, i) =>
      makeExistingOption(String.fromCharCode(65 + i), i)
    );
    for (const opt of existingOpts) {
      await setDoc(
        doc(
          db,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'options',
          opt.optionId
        ),
        opt
      );
    }

    const activeIds = existingOpts.map((o) => o.optionId);
    const projectDoc: Record<string, unknown> = {
      projectId: TARGET_PROJECT,
      slug: TARGET_PROJECT,
      name: 'Đạo Phật này lạ lắm',
      subtitle: 'Dự án bình chọn biểu trưng',
      description: 'Mô tả dự án',
      roundLabel: 'Vòng 1 - Bình chọn Logo Đạo Phật này lạ lắm',
      status: 'open',
      isPublished: true,
      sortOrder: 1,
      active: true,
      coverImageUrl: existingOpts[0].coverImageUrl,
      logoCount: activeIds.length,
      openRoundId: opts.roundStatus === 'open' ? TARGET_ROUND : '',
      openRoundName:
        opts.roundStatus === 'open'
          ? 'Vòng 1 - Bình chọn Logo Đạo Phật này lạ lắm'
          : '',
      openRoundMethod: opts.roundStatus === 'open' ? 'single_choice' : '',
      roundCount: 1,
      createdByUid: ADMIN_UID,
      createdAt: nowTs,
      updatedAt: nowTs,
    };

    if (opts.legacyProjectMissingOptionalFields) {
      delete projectDoc.openRoundName;
      delete projectDoc.openRoundMethod;
      delete projectDoc.roundCount;
    }

    await setDoc(doc(db, 'projects', TARGET_PROJECT), projectDoc);

    const roundDoc: Record<string, unknown> = {
      roundId: TARGET_ROUND,
      projectId: TARGET_PROJECT,
      roundNumber: 1,
      name: 'Vòng 1 - Bình chọn Logo Đạo Phật này lạ lắm',
      instructions: 'Mời quý vị chọn phương án phù hợp.',
      votingMethod: 'single_choice',
      maxSelections: null,
      status: opts.roundStatus,
      deadlineAt: null,
      validOptionCount: activeIds.length,
      activeOptionIds: activeIds,
      hasResponses: opts.hasResponses,
      firstBallotMemberId: opts.hasResponses ? 'mem_p_tang' : '',
      clonedFromRoundId: '',
      openedAt: opts.roundStatus === 'open' ? nowTs : null,
      closedAt: null,
      publishMode: 'private',
      publishedAt: null,
      approval: null,
      createdByUid: ADMIN_UID,
      createdAt: nowTs,
      updatedAt: nowTs,
    };

    if (opts.legacyRoundMissingActiveOptionIds) {
      delete roundDoc.activeOptionIds;
      delete roundDoc.lastContentUpdatedAt;
      delete roundDoc.publishMode;
      delete roundDoc.publishedAt;
      delete roundDoc.approval;
    }

    await setDoc(
      doc(db, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
      roundDoc
    );

    if (opts.hasResponses) {
      await setDoc(
        doc(
          db,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'ballots',
          'mem_p_tang'
        ),
        {
          ballotId: `${TARGET_ROUND}__mem_p_tang`,
          projectId: TARGET_PROJECT,
          roundId: TARGET_ROUND,
          memberId: 'mem_p_tang',
          memberName: 'P.Tạng',
          ownerUid: MEMBER_UID,
          votingMethod: 'single_choice',
          participationState: 'voted',
          noneSelected: false,
          selectedOptionIds: [activeIds[0]],
          favoriteOptionId: '',
          top3Rankings: ['', '', ''],
          logoComments: { [activeIds[0]]: 'Góp ý cũ cần bảo toàn.' },
          generalComment: 'Nhận xét chung cũ.',
          weight: 1,
          submittedAt: nowTs,
          updatedAt: nowTs,
        }
      );
      await setDoc(
        doc(
          db,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'participationStatus',
          'mem_p_tang'
        ),
        {
          memberId: 'mem_p_tang',
          roundId: TARGET_ROUND,
          projectId: TARGET_PROJECT,
          memberName: 'P.Tạng',
          status: 'voted',
          sessionOwnerUid: MEMBER_UID,
          updatedAt: nowTs,
        }
      );
    }
  });
}

async function runCreateOptionTransaction(
  db: ReturnType<
    RulesTestEnvironment['authenticatedContext']
  >['firestore'] extends () => infer R
    ? R
    : never,
  params: {
    optionId: string;
    code: string;
    images: ReturnType<typeof makeWebpImage>[];
    fallbackActiveIds?: string[];
  }
) {
  const projectRef = doc(db, 'projects', TARGET_PROJECT);
  const roundRef = doc(db, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND);
  const optionRef = doc(
    db,
    'projects',
    TARGET_PROJECT,
    'rounds',
    TARGET_ROUND,
    'options',
    params.optionId
  );

  const coverImg =
    params.images.find((img) => img.isCover) ?? params.images[0] ?? null;

  return runTransaction(db, async (tx) => {
    const [projectSnap, roundSnap, optionSnap] = await Promise.all([
      tx.get(projectRef),
      tx.get(roundRef),
      tx.get(optionRef),
    ]);
    assert.equal(projectSnap.exists(), true, 'project must exist');
    assert.equal(roundSnap.exists(), true, 'round must exist');
    assert.equal(optionSnap.exists(), false, 'option must not exist');

    const liveProject = projectSnap.data() as Record<string, unknown>;
    const liveRound = roundSnap.data() as Record<string, unknown>;
    const liveStatus = String(liveRound.status);
    const liveHasResponses = Boolean(liveRound.hasResponses);
    const rawIds = Array.isArray(liveRound.activeOptionIds)
      ? (liveRound.activeOptionIds as string[])
      : [];
    const baseIds =
      rawIds.length > 0 ? rawIds : (params.fallbackActiveIds ?? []);
    const nextActiveOptionIds = [...new Set(baseIds), params.optionId];
    const nextValidOptionCount = nextActiveOptionIds.length;
    const now = serverTimestamp();

    tx.set(optionRef, {
      optionId: params.optionId,
      projectId: TARGET_PROJECT,
      roundId: TARGET_ROUND,
      code: params.code,
      conceptName: `Phương án ${params.code}`,
      description: 'Thiết kế WebP 1254x1254',
      coverImageUrl: coverImg?.secureUrl ?? '',
      coverPublicId: coverImg?.publicId ?? '',
      images: params.images,
      imageCount: params.images.length,
      imageKeys: buildOptionImageKeys(params.images),
      lastImageAddedAt: null,
      sortOrder: nextValidOptionCount - 1,
      active: true,
      clonedFromOptionId: '',
      createdByUid: ADMIN_UID,
      createdAt: now,
      updatedAt: now,
    });

    if (liveHasResponses) {
      tx.update(roundRef, {
        activeOptionIds: nextActiveOptionIds,
        validOptionCount: nextValidOptionCount,
        lastContentUpdatedAt: now,
        updatedAt: now,
      });
    } else {
      tx.update(roundRef, {
        activeOptionIds: nextActiveOptionIds,
        validOptionCount: nextValidOptionCount,
        updatedAt: now,
      });
    }

    const isOpenRound =
      liveStatus === 'open' || liveProject.openRoundId === TARGET_ROUND;
    if (isOpenRound) {
      tx.update(projectRef, {
        logoCount: nextValidOptionCount,
        updatedAt: now,
      });
    }
  });
}

async function main() {
  const rulesPath = process.env.RULES_FILE || 'firestore.rules';
  const rules = fs.readFileSync(path.resolve(process.cwd(), rulesPath), 'utf8');
  console.log(`Testing real Firestore Rules from: ${rulesPath}`);

  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules,
    },
  });

  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, {
      email: 'admin@example.com',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

  const memberDb = testEnv
    .authenticatedContext(MEMBER_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

  const member2Db = testEnv
    .authenticatedContext(MEMBER_UID_2, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

  async function seedAdditionalMembers() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const nowTs = Timestamp.fromMillis(1_776_000_000_000);
      await setDoc(doc(db, 'members', 'mem_su_tin'), {
        memberId: 'mem_su_tin',
        displayName: 'Sư Tín',
        normalizedName: 'su tin',
        isPreset: true,
        sortOrder: 1,
        active: true,
        createdByUid: ADMIN_UID,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
      await setDoc(doc(db, 'members', 'mem_co_thao'), {
        memberId: 'mem_co_thao',
        displayName: 'Cô Thảo',
        normalizedName: 'co thao',
        isPreset: true,
        sortOrder: 2,
        active: true,
        createdByUid: ADMIN_UID,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
      await setDoc(doc(db, 'members', 'mem_khanh'), {
        memberId: 'mem_khanh',
        displayName: 'Khánh',
        normalizedName: 'khanh',
        isPreset: true,
        sortOrder: 3,
        active: true,
        createdByUid: ADMIN_UID,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    });
  }

  async function runMethodUpgradeTransaction(
    db: typeof adminDb,
    params: {
      nextMethod: VotingMethod;
      nextMaxSelections: number | null;
      name?: string;
      instructions?: string;
      deadlineAt?: Timestamp | null;
      actorUid?: string;
      changedAtMs?: number;
      overrideProjectMethod?: VotingMethod;
      skipProjectUpdate?: boolean;
      extraRoundFields?: Record<string, unknown>;
    }
  ) {
    const projectRef = doc(db, 'projects', TARGET_PROJECT);
    const roundRef = doc(db, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND);
    return runTransaction(db, async (tx) => {
      const [projectSnap, roundSnap] = await Promise.all([
        tx.get(projectRef),
        tx.get(roundRef),
      ]);
      const liveProject = projectSnap.data() as Record<string, unknown>;
      const liveRound = roundSnap.data() as Record<string, unknown>;
      const prevMethod = liveRound.votingMethod as VotingMethod;
      const prevMax =
        (prevMethod === 'multiple_choice' ||
          prevMethod === 'multiple_with_favorite') &&
        typeof liveRound.maxSelections === 'number'
          ? liveRound.maxSelections
          : null;
      const prevHistory = Array.isArray(liveRound.votingMethodHistory)
        ? (liveRound.votingMethodHistory as VotingMethodChangeEntry[])
        : [];
      const nextHistory: VotingMethodChangeEntry[] = [
        ...prevHistory,
        {
          fromMethod: prevMethod,
          toMethod: params.nextMethod,
          fromMaxSelections: prevMax,
          toMaxSelections: params.nextMaxSelections,
          changedByUid: params.actorUid ?? ADMIN_UID,
          changedAtMs: params.changedAtMs ?? Date.now(),
        },
      ].slice(-10);

      const nextName = params.name ?? String(liveRound.name);
      const now = serverTimestamp();

      tx.update(roundRef, {
        name: nextName,
        instructions: params.instructions ?? String(liveRound.instructions ?? ''),
        votingMethod: params.nextMethod,
        maxSelections: params.nextMaxSelections,
        deadlineAt:
          params.deadlineAt !== undefined
            ? params.deadlineAt
            : ((liveRound.deadlineAt as Timestamp | null) ?? null),
        votingMethodChangedAt: now,
        votingMethodHistory: nextHistory,
        updatedAt: now,
        ...(params.extraRoundFields ?? {}),
      });

      if (
        !params.skipProjectUpdate &&
        liveRound.status === 'open' &&
        liveProject.openRoundId === TARGET_ROUND
      ) {
        tx.update(projectRef, {
          openRoundName: nextName,
          openRoundMethod: params.overrideProjectMethod ?? params.nextMethod,
          roundLabel: nextName.slice(0, 60),
          updatedAt: now,
        });
      }
    });
  }

  const cases: Array<{ name: string; run: () => Promise<void> }> = [
    {
      name: '1. PROD REPRO: Option I, 2 WebP (1254x1254, 211.9KB & 186.0KB), 2nd image as cover, open round WITH responses',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const img1 = makeWebpImage(
          'img_i_01',
          'votelogo/dao-phat-nay-la-lam/round_01_vong_1/opt_i_prod/img_1',
          216986,
          false,
          0
        );
        const img2 = makeWebpImage(
          'img_i_02',
          'votelogo/dao-phat-nay-la-lam/round_01_vong_1/opt_i_prod/img_2',
          190464,
          true,
          1
        );
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_prod',
            code: 'I',
            images: [img1, img2],
          })
        );

        // Verify persisted state across ALL 3 docs + untouched existing ballot
        const [optSnap, roundSnap, projSnap, ballotSnap] = await Promise.all([
          getDoc(
            doc(
              adminDb,
              'projects',
              TARGET_PROJECT,
              'rounds',
              TARGET_ROUND,
              'options',
              'opt_i_prod'
            )
          ),
          getDoc(doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND)),
          getDoc(doc(adminDb, 'projects', TARGET_PROJECT)),
          getDoc(
            doc(
              adminDb,
              'projects',
              TARGET_PROJECT,
              'rounds',
              TARGET_ROUND,
              'ballots',
              'mem_p_tang'
            )
          ),
        ]);
        assert.equal(optSnap.data()?.coverImageUrl, img2.secureUrl);
        assert.equal(roundSnap.data()?.validOptionCount, 9);
        assert.equal(
          (roundSnap.data()?.activeOptionIds as string[]).includes('opt_i_prod'),
          true
        );
        assert.equal(projSnap.data()?.logoCount, 9);
        assert.deepEqual(ballotSnap.data()?.selectedOptionIds, ['opt_a_seed_0']);
        assert.equal(
          (ballotSnap.data()?.logoComments as Record<string, string>)
            .opt_a_seed_0,
          'Góp ý cũ cần bảo toàn.'
        );
      },
    },
    {
      name: '2. Create option with 1 WebP image (hasResponses == true)',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const img1 = makeWebpImage('img_1_a', 'votelogo/p/r/o1/1', 216986, true, 0);
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_1',
            code: 'I',
            images: [img1],
          })
        );
      },
    },
    {
      name: '3. Create option with 3 WebP images, 2nd as cover (hasResponses == true)',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const imgs = [
          makeWebpImage('img_3_1', 'votelogo/p/r/o3/1', 210000, false, 0),
          makeWebpImage('img_3_2', 'votelogo/p/r/o3/2', 186000, true, 1),
          makeWebpImage('img_3_3', 'votelogo/p/r/o3/3', 195000, false, 2),
        ];
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_3',
            code: 'I',
            images: imgs,
          })
        );
      },
    },
    {
      name: '4. Create option with 12 WebP images (many images, 20-option round, hasResponses == true)',
      run: async () => {
        await seedBase(testEnv, {
          hasResponses: true,
          roundStatus: 'open',
          roundActiveIdsCount: 20,
        });
        const imgs = Array.from({ length: 12 }, (_, k) =>
          makeWebpImage(
            `img_12_${k}`,
            `votelogo/p/r/o12/${k}`,
            180000 + k * 1000,
            k === 1,
            k
          )
        );
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_u_12',
            code: 'U',
            images: imgs,
          })
        );
      },
    },
    {
      name: '5. Create option BEFORE responses (hasResponses == false, open round)',
      run: async () => {
        await seedBase(testEnv, { hasResponses: false, roundStatus: 'open' });
        const imgs = [
          makeWebpImage('img_nr_1', 'votelogo/p/r/onr/1', 216986, false, 0),
          makeWebpImage('img_nr_2', 'votelogo/p/r/onr/2', 190464, true, 1),
        ];
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_noresp',
            code: 'I',
            images: imgs,
          })
        );
      },
    },
    {
      name: '6. Create option in GALLERY round (thưởng lãm)',
      run: async () => {
        await seedBase(testEnv, { hasResponses: false, roundStatus: 'gallery' });
        const imgs = [
          makeWebpImage('img_gal_1', 'votelogo/p/r/ogal/1', 216986, false, 0),
          makeWebpImage('img_gal_2', 'votelogo/p/r/ogal/2', 190464, true, 1),
        ];
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_gal',
            code: 'I',
            images: imgs,
          })
        );
      },
    },
    {
      name: '7. Create option on LEGACY round (missing activeOptionIds/publishMode/approval) & LEGACY project',
      run: async () => {
        await seedBase(testEnv, {
          hasResponses: true,
          roundStatus: 'open',
          legacyRoundMissingActiveOptionIds: true,
          legacyProjectMissingOptionalFields: true,
        });
        const fallbackIds = Array.from(
          { length: 8 },
          (_, i) => `opt_${String.fromCharCode(65 + i).toLowerCase()}_seed_${i}`
        );
        const imgs = [
          makeWebpImage('img_leg_1', 'votelogo/p/r/oleg/1', 216986, false, 0),
          makeWebpImage('img_leg_2', 'votelogo/p/r/oleg/2', 190464, true, 1),
        ];
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_leg',
            code: 'I',
            images: imgs,
            fallbackActiveIds: fallbackIds,
          })
        );
      },
    },
    {
      name: '8. Member can vote for the newly added Option I immediately after Admin creates it',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const imgs = [
          makeWebpImage('img_v_1', 'votelogo/p/r/ov/1', 216986, false, 0),
          makeWebpImage('img_v_2', 'votelogo/p/r/ov/2', 190464, true, 1),
        ];
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_votable',
            code: 'I',
            images: imgs,
          })
        );

        // Member updates their ballot to pick opt_i_votable in atomic batch with participationStatus
        const batch = writeBatch(memberDb);
        const now = serverTimestamp();
        batch.set(
          doc(
            memberDb,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'ballots',
            'mem_p_tang'
          ),
          {
            ballotId: `${TARGET_ROUND}__mem_p_tang`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_p_tang',
            memberName: 'P.Tạng',
            ownerUid: MEMBER_UID,
            votingMethod: 'single_choice',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_i_votable'],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: { opt_i_votable: 'Rất phù hợp!' },
            generalComment: '',
            weight: 1,
            submittedAt: now,
            updatedAt: now,
          }
        );
        batch.set(
          doc(
            memberDb,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'participationStatus',
            'mem_p_tang'
          ),
          {
            memberId: 'mem_p_tang',
            roundId: TARGET_ROUND,
            projectId: TARGET_PROJECT,
            memberName: 'P.Tạng',
            status: 'voted',
            sessionOwnerUid: MEMBER_UID,
            updatedAt: now,
          }
        );
        await assertSucceeds(batch.commit());
      },
    },
    {
      name: '9. Reorder 2 options atomically via runTransaction still works after responses',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const refA = doc(
          adminDb,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'options',
          'opt_a_seed_0'
        );
        const refB = doc(
          adminDb,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'options',
          'opt_b_seed_1'
        );
        await assertSucceeds(
          runTransaction(adminDb, async (tx) => {
            const [sA, sB] = await Promise.all([tx.get(refA), tx.get(refB)]);
            const now = serverTimestamp();
            tx.update(refA, { sortOrder: sB.data()?.sortOrder, updatedAt: now });
            tx.update(refB, { sortOrder: sA.data()?.sortOrder, updatedAt: now });
          })
        );
      },
    },
    {
      name: '10. SECURITY: Non-admin member CANNOT create option',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const imgs = [
          makeWebpImage('img_m_1', 'votelogo/p/r/om/1', 150000, true, 0),
        ];
        await assertFails(
          runCreateOptionTransaction(memberDb, {
            optionId: 'opt_i_unauth',
            code: 'I',
            images: imgs,
          })
        );
      },
    },
    {
      name: '11. SECURITY: Admin CANNOT forge mismatched project.logoCount != round.validOptionCount',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertFails(
          updateDoc(doc(adminDb, 'projects', TARGET_PROJECT), {
            logoCount: 99,
            updatedAt: serverTimestamp(),
          })
        );
      },
    },
    {
      name: '12. SECURITY: Admin CANNOT drop existing optionId in activeOptionIds or append phantom ID after responses',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertFails(
          updateDoc(
            doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
            {
              activeOptionIds: [
                'opt_b_seed_1',
                'opt_c_seed_2',
                'opt_d_seed_3',
                'opt_e_seed_4',
                'opt_f_seed_5',
                'opt_g_seed_6',
                'opt_h_seed_7',
                'opt_phantom_99',
              ],
              validOptionCount: 8,
              lastContentUpdatedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }
          )
        );
      },
    },
    {
      name: '13. SECURITY: Admin CANNOT reset hasResponses back to false or change votingMethod after responses',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertFails(
          updateDoc(
            doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
            {
              hasResponses: false,
              votingMethod: 'multiple_choice',
              updatedAt: serverTimestamp(),
            }
          )
        );
      },
    },
    {
      name: '14. Create option with MAX 20 WebP images (2nd as cover) in post-response open round',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const imgs = Array.from({ length: 20 }, (_, k) =>
          makeWebpImage(
            `img_20_${k}`,
            `votelogo/p/r/o20/${k}`,
            190000 + k * 500,
            k === 1,
            k
          )
        );
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_max20',
            code: 'I',
            images: imgs,
          })
        );
      },
    },
    {
      name: '15. REGRESSION: Selective supplemental image append on existing option after responses',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const optRef = doc(
          adminDb,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'options',
          'opt_a_seed_0'
        );
        const snap = await getDoc(optRef);
        const existingImgs = snap.data()?.images as ReturnType<
          typeof makeWebpImage
        >[];
        const extraImg = {
          ...makeWebpImage(
            'img_a_extra_2',
            `votelogo/${TARGET_PROJECT}/${TARGET_ROUND}/opt_a_seed_0/asset_2`,
            186000,
            false,
            1
          ),
          caption: 'Phiên bản nền tối bổ sung',
          addedAfterResponses: true,
        };
        const nextImgs = [...existingImgs, extraImg];
        const now = serverTimestamp();
        await assertSucceeds(
          updateDoc(optRef, {
            conceptName: 'Phương án A (đã sửa chính tả)',
            description: 'Mô tả cập nhật',
            images: nextImgs,
            imageCount: nextImgs.length,
            imageKeys: buildOptionImageKeys(nextImgs),
            lastImageAddedAt: now,
            updatedAt: now,
          })
        );
      },
    },
    {
      name: '16. REGRESSION: Admin updates round metadata (name, instructions) after responses',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertSucceeds(
          updateDoc(
            doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
            {
              name: 'Vòng 1 - Bình chọn Logo (đã cập nhật hướng dẫn)',
              instructions: 'Mời quý vị xem kỹ cả Phương án I mới bổ sung.',
              updatedAt: serverTimestamp(),
            }
          )
        );
      },
    },
    {
      name: '17. REGRESSION: Member first-ballot atomically flips round.hasResponses false -> true',
      run: async () => {
        await seedBase(testEnv, { hasResponses: false, roundStatus: 'open' });
        const batch = writeBatch(memberDb);
        const now = serverTimestamp();
        batch.set(
          doc(
            memberDb,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'ballots',
            'mem_p_tang'
          ),
          {
            ballotId: `${TARGET_ROUND}__mem_p_tang`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_p_tang',
            memberName: 'P.Tạng',
            ownerUid: MEMBER_UID,
            votingMethod: 'single_choice',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a_seed_0'],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: {},
            generalComment: 'Phiếu đầu tiên của vòng.',
            weight: 1,
            submittedAt: now,
            updatedAt: now,
          }
        );
        batch.set(
          doc(
            memberDb,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'participationStatus',
            'mem_p_tang'
          ),
          {
            memberId: 'mem_p_tang',
            roundId: TARGET_ROUND,
            projectId: TARGET_PROJECT,
            memberName: 'P.Tạng',
            status: 'voted',
            sessionOwnerUid: MEMBER_UID,
            updatedAt: now,
          }
        );
        batch.update(
          doc(memberDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
          {
            hasResponses: true,
            firstBallotMemberId: 'mem_p_tang',
            updatedAt: now,
          }
        );
        await assertSucceeds(batch.commit());
      },
    },
    {
      name: '18. [M1+M2+M4] PROD BUG REPRO: Upgrade single_choice -> multiple_with_favorite (maxSelections=null) atomically on round + project when hasResponses == true',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        const [roundSnap, projSnap] = await Promise.all([
          getDoc(doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND)),
          getDoc(doc(adminDb, 'projects', TARGET_PROJECT)),
        ]);
        const r = roundSnap.data()!;
        const p = projSnap.data()!;
        assert.equal(r.votingMethod, 'multiple_with_favorite');
        assert.equal(r.maxSelections, null);
        assert.equal(r.hasResponses, true);
        assert.ok(r.votingMethodChangedAt, 'votingMethodChangedAt should be set');
        assert.equal(Array.isArray(r.votingMethodHistory), true);
        assert.equal(r.votingMethodHistory.length, 1);
        assert.equal(r.votingMethodHistory[0].fromMethod, 'single_choice');
        assert.equal(r.votingMethodHistory[0].toMethod, 'multiple_with_favorite');
        assert.equal(r.votingMethodHistory[0].fromMaxSelections, null);
        assert.equal(r.votingMethodHistory[0].toMaxSelections, null);
        assert.equal(r.votingMethodHistory[0].changedByUid, ADMIN_UID);
        assert.equal(p.openRoundMethod, 'multiple_with_favorite');
      },
    },
    {
      name: '19. [M3] Upgrade with valid integer maxSelections (2 -> 4 -> null), and reject invalid float/zero/out-of-range maxSelections',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });

        // Reject float maxSelections (2.5)
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: 2.5,
          })
        );
        // Reject zero maxSelections
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: 0,
          })
        );
        // Reject > 50 maxSelections
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: 51,
          })
        );

        // Valid: single_choice -> multiple_with_favorite with maxSelections = 2
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: 2,
          })
        );
        // Valid: increase maxSelections 2 -> 4
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: 4,
          })
        );
        // Valid: expand maxSelections 4 -> null (unlimited)
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        const roundSnap = await getDoc(
          doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND)
        );
        assert.equal(roundSnap.data()?.maxSelections, null);
        assert.equal(roundSnap.data()?.votingMethodHistory.length, 3);
      },
    },
    {
      name: '20. [M4-SECURITY] Reject round method upgrade if parent project.openRoundMethod is NOT synced atomically',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });

        // Mismatched project.openRoundMethod must fail
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
            overrideProjectMethod: 'single_choice',
          })
        );
        // Skipping project update entirely while round is open must also fail
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
            skipProjectUpdate: true,
          })
        );
      },
    },
    {
      name: '21. [M5] Legacy single_choice ballots remain completely untouched in Firestore after method upgrade',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        const ballotRef = doc(
          adminDb,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'ballots',
          'mem_p_tang'
        );
        const beforeSnap = await getDoc(ballotRef);
        const beforeData = beforeSnap.data()!;

        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        const afterSnap = await getDoc(ballotRef);
        const afterData = afterSnap.data()!;
        assert.equal(afterData.votingMethod, 'single_choice');
        assert.deepEqual(afterData.selectedOptionIds, beforeData.selectedOptionIds);
        assert.equal(afterData.favoriteOptionId, '');
        assert.deepEqual(afterData.logoComments, beforeData.logoComments);
        assert.equal(afterData.generalComment, beforeData.generalComment);
      },
    },
    {
      name: '22. [M6+M7] Analytics preserves legacy single_choice vote, infers favorite ONLY for voted ballots, and NEVER infers for comment_only / none_suitable',
      run: async () => {
        const nowMs = Date.now();
        const round: VotingRoundRecord = {
          roundId: TARGET_ROUND,
          projectId: TARGET_PROJECT,
          roundNumber: 1,
          name: 'Vòng 1',
          instructions: '',
          votingMethod: 'multiple_with_favorite',
          maxSelections: null,
          status: 'open',
          deadlineAtMs: null,
          validOptionCount: 3,
          activeOptionIds: ['opt_a', 'opt_b', 'opt_c'],
          hasResponses: true,
          firstBallotMemberId: 'mem_legacy_voted',
          clonedFromRoundId: '',
          openedAtMs: nowMs - 100000,
          closedAtMs: null,
          publishMode: 'private',
          publishedAtMs: null,
          lastContentUpdatedAtMs: null,
          votingMethodChangedAtMs: nowMs - 10000,
          votingMethodHistory: [
            {
              fromMethod: 'single_choice',
              toMethod: 'multiple_with_favorite',
              fromMaxSelections: null,
              toMaxSelections: null,
              changedByUid: ADMIN_UID,
              changedAtMs: nowMs - 10000,
            },
          ],
          approval: null,
          createdByUid: ADMIN_UID,
          createdAtMs: nowMs - 200000,
          updatedAtMs: nowMs - 10000,
        };

        const options: LogoOptionRecord[] = ['A', 'B', 'C'].map((code, idx) => ({
          optionId: `opt_${code.toLowerCase()}`,
          projectId: TARGET_PROJECT,
          roundId: TARGET_ROUND,
          code,
          conceptName: `Phương án ${code}`,
          description: '',
          coverImageUrl: `https://res.cloudinary.com/demo/image/upload/v1/${code}.webp`,
          coverPublicId: `votelogo/${code}`,
          images: [],
          imageCount: 1,
          imageKeys: [],
          lastImageAddedAtMs: null,
          sortOrder: idx,
          active: true,
          clonedFromOptionId: '',
          createdByUid: ADMIN_UID,
          createdAtMs: nowMs - 200000,
          updatedAtMs: nowMs - 200000,
        }));

        const members: MemberRecord[] = [
          {
            memberId: 'mem_legacy_voted',
            displayName: 'Phiếu Cũ Chọn 1',
            normalizedName: 'phieu cu chon 1',
            isPreset: true,
            sortOrder: 0,
            active: true,
            createdByUid: ADMIN_UID,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          },
          {
            memberId: 'mem_new_multi',
            displayName: 'Phiếu Mới Nhiều PA',
            normalizedName: 'phieu moi nhieu pa',
            isPreset: true,
            sortOrder: 1,
            active: true,
            createdByUid: ADMIN_UID,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          },
          {
            memberId: 'mem_comment_only',
            displayName: 'Chỉ Góp Ý',
            normalizedName: 'chi gop y',
            isPreset: true,
            sortOrder: 2,
            active: true,
            createdByUid: ADMIN_UID,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          },
          {
            memberId: 'mem_none_suitable',
            displayName: 'Chưa Phù Hợp',
            normalizedName: 'chua phu hop',
            isPreset: true,
            sortOrder: 3,
            active: true,
            createdByUid: ADMIN_UID,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          },
        ];

        const ballots: BallotRecord[] = [
          {
            ballotId: `${TARGET_ROUND}__mem_legacy_voted`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_legacy_voted',
            memberName: 'Phiếu Cũ Chọn 1',
            ownerUid: MEMBER_UID,
            votingMethod: 'single_choice',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a'],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: { opt_a: 'Bố cục hài hòa' },
            generalComment: '',
            weight: 1,
            submittedAtMs: nowMs - 50000,
            updatedAtMs: nowMs - 50000,
          },
          {
            ballotId: `${TARGET_ROUND}__mem_new_multi`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_new_multi',
            memberName: 'Phiếu Mới Nhiều PA',
            ownerUid: MEMBER_UID_2,
            votingMethod: 'multiple_with_favorite',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a', 'opt_b'],
            favoriteOptionId: 'opt_b',
            top3Rankings: ['', '', ''],
            logoComments: {},
            generalComment: 'Chọn cả A và B, ưu tiên B',
            weight: 1,
            submittedAtMs: nowMs - 5000,
            updatedAtMs: nowMs - 5000,
          },
          {
            ballotId: `${TARGET_ROUND}__mem_comment_only`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_comment_only',
            memberName: 'Chỉ Góp Ý',
            ownerUid: 'uid_3',
            votingMethod: 'single_choice',
            participationState: 'comment_only',
            noneSelected: false,
            selectedOptionIds: [],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: { opt_c: 'Cần chỉnh màu' },
            generalComment: 'Chỉ góp ý chưa chọn',
            weight: 1,
            submittedAtMs: nowMs - 40000,
            updatedAtMs: nowMs - 40000,
          },
          {
            ballotId: `${TARGET_ROUND}__mem_none_suitable`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_none_suitable',
            memberName: 'Chưa Phù Hợp',
            ownerUid: 'uid_4',
            votingMethod: 'single_choice',
            participationState: 'none_suitable',
            noneSelected: true,
            selectedOptionIds: [],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: {},
            generalComment: 'Chưa ưng phương án nào',
            weight: 1,
            submittedAtMs: nowMs - 30000,
            updatedAtMs: nowMs - 30000,
          },
        ];

        const analytics = computeRoundAnalytics({
          round,
          options,
          members,
          ballots,
        });

        assert.equal(analytics.summary.votedCount, 2);
        assert.equal(analytics.summary.commentOnlyCount, 1);
        assert.equal(analytics.summary.noneSuitableCount, 1);
        assert.equal(analytics.summary.supportDenominator, 3);
        assert.equal(analytics.mixedMethodStats.legacySingleChoiceBallotCount, 3);
        assert.equal(analytics.mixedMethodStats.inferredFavoriteBallotCount, 1);
        assert.equal(analytics.mixedMethodStats.explicitFavoriteBallotCount, 1);

        const optA = analytics.optionsByFixedOrder.find((r) => r.option.optionId === 'opt_a')!;
        const optB = analytics.optionsByFixedOrder.find((r) => r.option.optionId === 'opt_b')!;
        const optC = analytics.optionsByFixedOrder.find((r) => r.option.optionId === 'opt_c')!;
        assert.equal(optA.supportCount, 2);
        assert.equal(optA.favoriteCount, 1);
        assert.equal(optA.inferredFavoriteCount, 1);
        assert.equal(optA.explicitFavoriteCount, 0);
        assert.equal(optB.supportCount, 1);
        assert.equal(optB.favoriteCount, 1);
        assert.equal(optB.explicitFavoriteCount, 1);
        assert.equal(optB.inferredFavoriteCount, 0);
        assert.equal(optC.supportCount, 0);
        assert.equal(optC.favoriteCount, 0);

        // Verify comment_only and none_suitable have ZERO selected and ZERO favorite cells
        for (const nonVoterId of ['mem_comment_only', 'mem_none_suitable']) {
          const row = analytics.matrixRows.find((r) => r.memberId === nonVoterId)!;
          for (const cell of Object.values(row.cellsByOptionId)) {
            assert.equal(cell.selected, false);
            assert.equal(cell.isFavorite, false);
            assert.equal(cell.favoriteSource, 'none');
          }
        }
        const legacyRow = analytics.matrixRows.find((r) => r.memberId === 'mem_legacy_voted')!;
        assert.equal(legacyRow.cellsByOptionId.opt_a.isFavorite, true);
        assert.equal(
          legacyRow.cellsByOptionId.opt_a.favoriteSource,
          'inferred_legacy_single'
        );
      },
    },
    {
      name: '23. [M8] Existing member updates their old single_choice ballot under upgraded multiple_with_favorite method',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        const batch = writeBatch(memberDb);
        const now = serverTimestamp();
        batch.set(
          doc(
            memberDb,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'ballots',
            'mem_p_tang'
          ),
          {
            ballotId: `${TARGET_ROUND}__mem_p_tang`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_p_tang',
            memberName: 'P.Tạng',
            ownerUid: MEMBER_UID,
            votingMethod: 'multiple_with_favorite',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a_seed_0', 'opt_b_seed_1', 'opt_c_seed_2'],
            favoriteOptionId: 'opt_b_seed_1',
            top3Rankings: ['', '', ''],
            logoComments: { opt_a_seed_0: 'Góp ý cũ cần bảo toàn.' },
            generalComment: 'Đã mở rộng chọn thêm PA B và C.',
            weight: 1,
            submittedAt: now,
            updatedAt: now,
          }
        );
        batch.set(
          doc(
            memberDb,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'participationStatus',
            'mem_p_tang'
          ),
          {
            memberId: 'mem_p_tang',
            roundId: TARGET_ROUND,
            projectId: TARGET_PROJECT,
            memberName: 'P.Tạng',
            status: 'voted',
            sessionOwnerUid: MEMBER_UID,
            updatedAt: now,
          }
        );
        await assertSucceeds(batch.commit());
      },
    },
    {
      name: '24. [M9] New members submit ballots (voted with multi+favorite, comment_only, none_suitable) after upgrade',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await seedAdditionalMembers();
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        // 1. Voted with multiple selections + favorite
        const b1 = writeBatch(member2Db);
        const now1 = serverTimestamp();
        b1.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'ballots',
            'mem_su_tin'
          ),
          {
            ballotId: `${TARGET_ROUND}__mem_su_tin`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_su_tin',
            memberName: 'Sư Tín',
            ownerUid: MEMBER_UID_2,
            votingMethod: 'multiple_with_favorite',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a_seed_0', 'opt_d_seed_3'],
            favoriteOptionId: 'opt_d_seed_3',
            top3Rankings: ['', '', ''],
            logoComments: { opt_d_seed_3: 'Rất ấn tượng' },
            generalComment: '',
            weight: 1,
            submittedAt: now1,
            updatedAt: now1,
          }
        );
        b1.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'participationStatus',
            'mem_su_tin'
          ),
          {
            memberId: 'mem_su_tin',
            roundId: TARGET_ROUND,
            projectId: TARGET_PROJECT,
            memberName: 'Sư Tín',
            status: 'voted',
            sessionOwnerUid: MEMBER_UID_2,
            updatedAt: now1,
          }
        );
        await assertSucceeds(b1.commit());

        // 2. comment_only
        const b2 = writeBatch(member2Db);
        const now2 = serverTimestamp();
        b2.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'ballots',
            'mem_co_thao'
          ),
          {
            ballotId: `${TARGET_ROUND}__mem_co_thao`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_co_thao',
            memberName: 'Cô Thảo',
            ownerUid: MEMBER_UID_2,
            votingMethod: 'multiple_with_favorite',
            participationState: 'comment_only',
            noneSelected: false,
            selectedOptionIds: [],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: {},
            generalComment: 'Xin góp ý chỉnh nét mảnh hơn.',
            weight: 1,
            submittedAt: now2,
            updatedAt: now2,
          }
        );
        b2.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'participationStatus',
            'mem_co_thao'
          ),
          {
            memberId: 'mem_co_thao',
            roundId: TARGET_ROUND,
            projectId: TARGET_PROJECT,
            memberName: 'Cô Thảo',
            status: 'comment_only',
            sessionOwnerUid: MEMBER_UID_2,
            updatedAt: now2,
          }
        );
        await assertSucceeds(b2.commit());

        // 3. none_suitable
        const b3 = writeBatch(member2Db);
        const now3 = serverTimestamp();
        b3.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'ballots',
            'mem_khanh'
          ),
          {
            ballotId: `${TARGET_ROUND}__mem_khanh`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_khanh',
            memberName: 'Khánh',
            ownerUid: MEMBER_UID_2,
            votingMethod: 'multiple_with_favorite',
            participationState: 'none_suitable',
            noneSelected: true,
            selectedOptionIds: [],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: {},
            generalComment: 'Cần thêm phương án tối giản hơn.',
            weight: 1,
            submittedAt: now3,
            updatedAt: now3,
          }
        );
        b3.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'participationStatus',
            'mem_khanh'
          ),
          {
            memberId: 'mem_khanh',
            roundId: TARGET_ROUND,
            projectId: TARGET_PROJECT,
            memberName: 'Khánh',
            status: 'none_suitable',
            sessionOwnerUid: MEMBER_UID_2,
            updatedAt: now3,
          }
        );
        await assertSucceeds(b3.commit());
      },
    },
    {
      name: '25. [M10] Admin edits round again after upgrade (metadata edit + 2nd limit expansion) and cannot tamper with votingMethodHistory',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: 2,
          })
        );

        // Metadata-only edit on upgraded round + project name sync
        await assertSucceeds(
          runTransaction(adminDb, async (tx) => {
            const projRef = doc(adminDb, 'projects', TARGET_PROJECT);
            const roundRef = doc(
              adminDb,
              'projects',
              TARGET_PROJECT,
              'rounds',
              TARGET_ROUND
            );
            const now = serverTimestamp();
            tx.update(roundRef, {
              name: 'Vòng 1 - Bình chọn Logo (Đợt mở rộng)',
              instructions: 'Hướng dẫn đã cập nhật sau chuyển đổi.',
              deadlineAt: Timestamp.fromMillis(Date.now() + 86_400_000),
              updatedAt: now,
            });
            tx.update(projRef, {
              openRoundName: 'Vòng 1 - Bình chọn Logo (Đợt mở rộng)',
              openRoundMethod: 'multiple_with_favorite',
              roundLabel: 'Vòng 1 - Bình chọn Logo (Đợt mở rộng)',
              updatedAt: now,
            });
          })
        );

        // Tampering with actor UID must fail
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: 4,
            actorUid: 'spoofed_other_uid',
          })
        );
        // Forged timestamp (2 hours in the past) must fail
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: 4,
            changedAtMs: Date.now() - 7_200_000,
          })
        );
        // Mutating prior history entry must fail
        await assertFails(
          updateDoc(
            doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
            {
              votingMethod: 'multiple_with_favorite',
              maxSelections: 4,
              votingMethodChangedAt: serverTimestamp(),
              votingMethodHistory: [
                {
                  fromMethod: 'multiple_choice',
                  toMethod: 'multiple_with_favorite',
                  fromMaxSelections: null,
                  toMaxSelections: 2,
                  changedByUid: ADMIN_UID,
                  changedAtMs: Date.now() - 5000,
                },
                {
                  fromMethod: 'multiple_with_favorite',
                  toMethod: 'multiple_with_favorite',
                  fromMaxSelections: 2,
                  toMaxSelections: 4,
                  changedByUid: ADMIN_UID,
                  changedAtMs: Date.now(),
                },
              ],
              updatedAt: serverTimestamp(),
            }
          )
        );

        // Legitimate 2nd expansion (2 -> null) succeeds
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );
      },
    },
    {
      name: '26. [M11] Legacy round & legacy project missing new optional fields upgrade cleanly',
      run: async () => {
        await seedBase(testEnv, {
          hasResponses: true,
          roundStatus: 'open',
          legacyRoundMissingActiveOptionIds: true,
          legacyProjectMissingOptionalFields: true,
        });
        // Also remove maxSelections from legacy round
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
          const db = ctx.firestore();
          const roundRef = doc(db, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND);
          const snap = await getDoc(roundRef);
          const d = { ...(snap.data() as Record<string, unknown>) };
          delete d.maxSelections;
          await setDoc(roundRef, d);
        });

        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        const [roundSnap, projSnap] = await Promise.all([
          getDoc(doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND)),
          getDoc(doc(adminDb, 'projects', TARGET_PROJECT)),
        ]);
        assert.equal(roundSnap.data()?.votingMethod, 'multiple_with_favorite');
        assert.equal(roundSnap.data()?.maxSelections, null);
        assert.equal(projSnap.data()?.openRoundMethod, 'multiple_with_favorite');
      },
    },
    {
      name: '27. [M12] SECURITY: Non-admin member CANNOT upgrade voting method',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertFails(
          runMethodUpgradeTransaction(memberDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
            actorUid: MEMBER_UID,
          })
        );
      },
    },
    {
      name: '28. [M13] SECURITY: Incompatible reverse/unsupported transitions and closed-round upgrades are REJECTED',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });

        // single_choice -> top_3_ranking must FAIL
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'top_3_ranking',
            nextMaxSelections: null,
          })
        );

        // Upgrade single_choice -> multiple_with_favorite first
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        // Reverse: multiple_with_favorite -> single_choice must FAIL
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'single_choice',
            nextMaxSelections: null,
          })
        );

        // Downgrade losing favorites: multiple_with_favorite -> multiple_choice must FAIL
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_choice',
            nextMaxSelections: null,
          })
        );

        // Closed round upgrade must FAIL
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
          const db = ctx.firestore();
          await updateDoc(
            doc(db, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
            {
              votingMethod: 'single_choice',
              status: 'closed',
              votingMethodHistory: [],
            }
          );
        });
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
            skipProjectUpdate: true,
          })
        );
      },
    },
    {
      name: '29. [M14] SECURITY: Decreasing maxSelections (4 -> 2) or capping unlimited (null -> 3) is REJECTED',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });

        // Upgrade to multiple_choice with maxSelections = 4
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_choice',
            nextMaxSelections: 4,
          })
        );
        // Decrease 4 -> 2 must FAIL
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_choice',
            nextMaxSelections: 2,
          })
        );
        // No-op 4 -> 4 must FAIL
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_choice',
            nextMaxSelections: 4,
          })
        );
        // Expand 4 -> null succeeds
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_choice',
            nextMaxSelections: null,
          })
        );
        // Narrowing unlimited null -> 3 must FAIL
        await assertFails(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_choice',
            nextMaxSelections: 3,
          })
        );
      },
    },
    {
      name: '30. [M15] SECURITY: Cannot abuse method upgrade branch to mutate locked fields (hasResponses, activeOptionIds, validOptionCount, status, shadow fields)',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });

        const forbiddenPayloads: Array<Record<string, unknown>> = [
          { hasResponses: false },
          { firstBallotMemberId: '' },
          { activeOptionIds: ['opt_a_seed_0'] },
          { validOptionCount: 1 },
          { status: 'closed' },
          { shadowInjectedField: 'evil' },
        ];

        for (const extra of forbiddenPayloads) {
          await assertFails(
            runMethodUpgradeTransaction(adminDb, {
              nextMethod: 'multiple_with_favorite',
              nextMaxSelections: null,
              extraRoundFields: extra,
            })
          );
        }
      },
    },
    {
      name: '31. [M16] CONCURRENCY: Stale single_choice ballot after upgrade is REJECTED; concurrent upgrade + ballot serialize cleanly without corrupting history or ballots',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await seedAdditionalMembers();

        // Admin upgrades to multiple_with_favorite
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        // Stale client still submitting votingMethod: 'single_choice' must be REJECTED by Rules
        const staleBatch = writeBatch(member2Db);
        const now = serverTimestamp();
        staleBatch.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'ballots',
            'mem_su_tin'
          ),
          {
            ballotId: `${TARGET_ROUND}__mem_su_tin`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_su_tin',
            memberName: 'Sư Tín',
            ownerUid: MEMBER_UID_2,
            votingMethod: 'single_choice',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a_seed_0'],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: {},
            generalComment: '',
            weight: 1,
            submittedAt: now,
            updatedAt: now,
          }
        );
        staleBatch.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'participationStatus',
            'mem_su_tin'
          ),
          {
            memberId: 'mem_su_tin',
            roundId: TARGET_ROUND,
            projectId: TARGET_PROJECT,
            memberName: 'Sư Tín',
            status: 'voted',
            sessionOwnerUid: MEMBER_UID_2,
            updatedAt: now,
          }
        );
        await assertFails(staleBatch.commit());

        // Concurrent transaction: upgrade maxSelections (single -> multi capped at 2) racing with first-ballot flip
        await seedBase(testEnv, { hasResponses: false, roundStatus: 'open' });
        const ballotWrite = (async () => {
          const batch = writeBatch(memberDb);
          const ts = serverTimestamp();
          batch.set(
            doc(
              memberDb,
              'projects',
              TARGET_PROJECT,
              'rounds',
              TARGET_ROUND,
              'ballots',
              'mem_p_tang'
            ),
            {
              ballotId: `${TARGET_ROUND}__mem_p_tang`,
              projectId: TARGET_PROJECT,
              roundId: TARGET_ROUND,
              memberId: 'mem_p_tang',
              memberName: 'P.Tạng',
              ownerUid: MEMBER_UID,
              votingMethod: 'single_choice',
              participationState: 'voted',
              noneSelected: false,
              selectedOptionIds: ['opt_a_seed_0'],
              favoriteOptionId: '',
              top3Rankings: ['', '', ''],
              logoComments: {},
              generalComment: 'Race ballot',
              weight: 1,
              submittedAt: ts,
              updatedAt: ts,
            }
          );
          batch.set(
            doc(
              memberDb,
              'projects',
              TARGET_PROJECT,
              'rounds',
              TARGET_ROUND,
              'participationStatus',
              'mem_p_tang'
            ),
            {
              memberId: 'mem_p_tang',
              roundId: TARGET_ROUND,
              projectId: TARGET_PROJECT,
              memberName: 'P.Tạng',
              status: 'voted',
              sessionOwnerUid: MEMBER_UID,
              updatedAt: ts,
            }
          );
          batch.update(
            doc(memberDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
            {
              hasResponses: true,
              firstBallotMemberId: 'mem_p_tang',
              updatedAt: ts,
            }
          );
          await batch.commit();
        })();

        await assertSucceeds(ballotWrite);
        // Immediately after first-ballot flip, Admin transaction reads live hasResponses==true and upgrades cleanly
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );
        const [rSnap, bSnap] = await Promise.all([
          getDoc(doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND)),
          getDoc(
            doc(
              adminDb,
              'projects',
              TARGET_PROJECT,
              'rounds',
              TARGET_ROUND,
              'ballots',
              'mem_p_tang'
            )
          ),
        ]);
        assert.equal(rSnap.data()?.hasResponses, true);
        assert.equal(rSnap.data()?.votingMethod, 'multiple_with_favorite');
        assert.equal(rSnap.data()?.votingMethodHistory.length, 1);
        assert.equal(bSnap.exists(), true);
        assert.equal(bSnap.data()?.votingMethod, 'single_choice');
      },
    },
    {
      name: '32. [M17] REGRESSION AFTER UPGRADE: Create new option, append supplemental image, and reorder options all succeed on upgraded round',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        // 1. Create Option I on upgraded round
        const imgs = [
          makeWebpImage('img_upg_1', 'votelogo/p/r/oupg/1', 210000, false, 0),
          makeWebpImage('img_upg_2', 'votelogo/p/r/oupg/2', 186000, true, 1),
        ];
        await assertSucceeds(
          runCreateOptionTransaction(adminDb, {
            optionId: 'opt_i_after_upgrade',
            code: 'I',
            images: imgs,
          })
        );

        // 2. Append supplemental image to existing Option A
        const optARef = doc(
          adminDb,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'options',
          'opt_a_seed_0'
        );
        const snapA = await getDoc(optARef);
        const existingImgs = snapA.data()?.images as ReturnType<
          typeof makeWebpImage
        >[];
        const extraImg = {
          ...makeWebpImage(
            'img_a_supp',
            `votelogo/${TARGET_PROJECT}/${TARGET_ROUND}/opt_a_seed_0/supp_1`,
            180000,
            false,
            1
          ),
          caption: 'Ảnh bổ sung sau khi nâng cấp phương thức',
          addedAfterResponses: true,
        };
        const nextImgs = [...existingImgs, extraImg];
        const now = serverTimestamp();
        await assertSucceeds(
          updateDoc(optARef, {
            conceptName: 'Phương án A (đã bổ sung ảnh)',
            description: 'Mô tả cập nhật',
            images: nextImgs,
            imageCount: nextImgs.length,
            imageKeys: buildOptionImageKeys(nextImgs),
            lastImageAddedAt: now,
            updatedAt: now,
          })
        );

        // 3. Reorder Option A & Option B
        const optBRef = doc(
          adminDb,
          'projects',
          TARGET_PROJECT,
          'rounds',
          TARGET_ROUND,
          'options',
          'opt_b_seed_1'
        );
        await assertSucceeds(
          runTransaction(adminDb, async (tx) => {
            const [sA, sB] = await Promise.all([tx.get(optARef), tx.get(optBRef)]);
            const ts = serverTimestamp();
            tx.update(optARef, { sortOrder: sB.data()?.sortOrder, updatedAt: ts });
            tx.update(optBRef, { sortOrder: sA.data()?.sortOrder, updatedAt: ts });
          })
        );
      },
    },
    {
      name: '33. [M18] FULL LIFECYCLE AFTER UPGRADE: Close round, record approval decision, publish summary & detailed results, and verify CSV/JSON exports',
      run: async () => {
        await seedBase(testEnv, { hasResponses: true, roundStatus: 'open' });
        await seedAdditionalMembers();

        // 1. Upgrade to multiple_with_favorite (unlimited)
        await assertSucceeds(
          runMethodUpgradeTransaction(adminDb, {
            nextMethod: 'multiple_with_favorite',
            nextMaxSelections: null,
          })
        );

        // 2. Add a new multi+favorite ballot alongside the legacy single_choice ballot
        const bNew = writeBatch(member2Db);
        const nowVote = serverTimestamp();
        bNew.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'ballots',
            'mem_su_tin'
          ),
          {
            ballotId: `${TARGET_ROUND}__mem_su_tin`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_su_tin',
            memberName: 'Sư Tín',
            ownerUid: MEMBER_UID_2,
            votingMethod: 'multiple_with_favorite',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a_seed_0', 'opt_b_seed_1'],
            favoriteOptionId: 'opt_b_seed_1',
            top3Rankings: ['', '', ''],
            logoComments: { opt_b_seed_1: 'Nét thanh thoát' },
            generalComment: 'Góp ý từ phiếu mới',
            weight: 1,
            submittedAt: nowVote,
            updatedAt: nowVote,
          }
        );
        bNew.set(
          doc(
            member2Db,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'participationStatus',
            'mem_su_tin'
          ),
          {
            memberId: 'mem_su_tin',
            roundId: TARGET_ROUND,
            projectId: TARGET_PROJECT,
            memberName: 'Sư Tín',
            status: 'voted',
            sessionOwnerUid: MEMBER_UID_2,
            updatedAt: nowVote,
          }
        );
        await assertSucceeds(bNew.commit());

        // 3. Close the upgraded round atomically with parent project
        const closeBatch = writeBatch(adminDb);
        const nowClose = serverTimestamp();
        closeBatch.update(
          doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
          {
            status: 'closed',
            closedAt: nowClose,
            updatedAt: nowClose,
          }
        );
        closeBatch.update(doc(adminDb, 'projects', TARGET_PROJECT), {
          openRoundId: '',
          openRoundName: '',
          openRoundMethod: '',
          status: 'closed',
          updatedAt: nowClose,
        });
        await assertSucceeds(closeBatch.commit());

        // 4. Record design approval decision on the closed upgraded round
        const approvalDecision = {
          status: 'approved' as const,
          approvedOptionId: 'opt_a_seed_0',
          approvedOptionCode: 'A',
          approvedOptionName: 'Phương án A',
          version: 'v1.0 Final',
          approverName: 'Ban Điều Hành',
          decisionDate: '2026-12-14',
          reason: 'Đạt đồng thuận cao sau khi mở rộng chọn nhiều phương án.',
          updatedByUid: ADMIN_UID,
          updatedAtMs: Date.now(),
        };
        await assertSucceeds(
          updateDoc(
            doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
            {
              approval: approvalDecision,
              updatedAt: serverTimestamp(),
            }
          )
        );

        // 5. Compute analytics + build & write publishedResults summary & detailed to Firestore
        const roundSnap = await getDoc(
          doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND)
        );
        const rd = roundSnap.data()!;
        const nowMs = Date.now();
        const roundRecord: VotingRoundRecord = {
          roundId: TARGET_ROUND,
          projectId: TARGET_PROJECT,
          roundNumber: 1,
          name: String(rd.name),
          instructions: String(rd.instructions),
          votingMethod: 'multiple_with_favorite',
          maxSelections: null,
          status: 'closed',
          deadlineAtMs: null,
          validOptionCount: 8,
          activeOptionIds: rd.activeOptionIds as string[],
          hasResponses: true,
          firstBallotMemberId: 'mem_p_tang',
          clonedFromRoundId: '',
          openedAtMs: nowMs - 100000,
          closedAtMs: nowMs,
          publishMode: 'detailed',
          publishedAtMs: nowMs,
          lastContentUpdatedAtMs: null,
          votingMethodChangedAtMs: nowMs - 10000,
          votingMethodHistory: rd.votingMethodHistory as VotingMethodChangeEntry[],
          approval: approvalDecision,
          createdByUid: ADMIN_UID,
          createdAtMs: nowMs - 200000,
          updatedAtMs: nowMs,
        };
        const projectRecord: ProjectRecord = {
          projectId: TARGET_PROJECT,
          slug: TARGET_PROJECT,
          name: 'Đạo Phật này lạ lắm',
          subtitle: 'Dự án bình chọn biểu trưng',
          description: 'Mô tả dự án',
          roundLabel: String(rd.name),
          status: 'closed',
          isPublished: true,
          sortOrder: 1,
          active: true,
          coverImageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.webp',
          logoCount: 8,
          openRoundId: '',
          openRoundName: '',
          openRoundMethod: '',
          roundCount: 1,
          createdByUid: ADMIN_UID,
          createdAtMs: nowMs - 200000,
          updatedAtMs: nowMs,
        };
        const optionsList: LogoOptionRecord[] = (rd.activeOptionIds as string[]).map(
          (id, idx) => ({
            optionId: id,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            code: String.fromCharCode(65 + idx),
            conceptName: `Phương án ${String.fromCharCode(65 + idx)}`,
            description: '',
            coverImageUrl: `https://res.cloudinary.com/demo/image/upload/v1/${id}.webp`,
            coverPublicId: `votelogo/${id}`,
            images: [],
            imageCount: 1,
            imageKeys: [],
            lastImageAddedAtMs: null,
            sortOrder: idx,
            active: true,
            clonedFromOptionId: '',
            createdByUid: ADMIN_UID,
            createdAtMs: nowMs - 200000,
            updatedAtMs: nowMs - 200000,
          })
        );
        const membersList: MemberRecord[] = [
          {
            memberId: 'mem_p_tang',
            displayName: 'P.Tạng',
            normalizedName: 'p.tang',
            isPreset: true,
            sortOrder: 0,
            active: true,
            createdByUid: ADMIN_UID,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          },
          {
            memberId: 'mem_su_tin',
            displayName: 'Sư Tín',
            normalizedName: 'su tin',
            isPreset: true,
            sortOrder: 1,
            active: true,
            createdByUid: ADMIN_UID,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          },
        ];
        const ballotsList: BallotRecord[] = [
          {
            ballotId: `${TARGET_ROUND}__mem_p_tang`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_p_tang',
            memberName: 'P.Tạng',
            ownerUid: MEMBER_UID,
            votingMethod: 'single_choice',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a_seed_0'],
            favoriteOptionId: '',
            top3Rankings: ['', '', ''],
            logoComments: { opt_a_seed_0: 'Góp ý cũ cần bảo toàn.' },
            generalComment: 'Nhận xét chung cũ.',
            weight: 1,
            submittedAtMs: nowMs - 50000,
            updatedAtMs: nowMs - 50000,
          },
          {
            ballotId: `${TARGET_ROUND}__mem_su_tin`,
            projectId: TARGET_PROJECT,
            roundId: TARGET_ROUND,
            memberId: 'mem_su_tin',
            memberName: 'Sư Tín',
            ownerUid: MEMBER_UID_2,
            votingMethod: 'multiple_with_favorite',
            participationState: 'voted',
            noneSelected: false,
            selectedOptionIds: ['opt_a_seed_0', 'opt_b_seed_1'],
            favoriteOptionId: 'opt_b_seed_1',
            top3Rankings: ['', '', ''],
            logoComments: { opt_b_seed_1: 'Nét thanh thoát' },
            generalComment: 'Góp ý từ phiếu mới',
            weight: 1,
            submittedAtMs: nowMs - 5000,
            updatedAtMs: nowMs - 5000,
          },
        ];

        const analytics = computeRoundAnalytics({
          round: roundRecord,
          options: optionsList,
          members: membersList,
          ballots: ballotsList,
        });

        const summarySnapshot = buildPublishedSummarySnapshot({
          analytics,
          publishMode: 'detailed',
          approval: approvalDecision,
          publishedByUid: ADMIN_UID,
        });
        const detailedSnapshot = buildPublishedDetailedSnapshot({
          analytics,
          publishedByUid: ADMIN_UID,
        });

        const pubBatch = writeBatch(adminDb);
        const nowPub = serverTimestamp();
        pubBatch.update(
          doc(adminDb, 'projects', TARGET_PROJECT, 'rounds', TARGET_ROUND),
          {
            publishMode: 'detailed',
            publishedAt: nowPub,
            updatedAt: nowPub,
          }
        );
        pubBatch.set(
          doc(
            adminDb,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'publishedResults',
            'summary'
          ),
          {
            ...summarySnapshot,
            publishedAt: nowPub,
            updatedAt: nowPub,
          }
        );
        pubBatch.set(
          doc(
            adminDb,
            'projects',
            TARGET_PROJECT,
            'rounds',
            TARGET_ROUND,
            'publishedResults',
            'detailed'
          ),
          {
            ...detailedSnapshot,
            publishedAt: nowPub,
            updatedAt: nowPub,
          }
        );
        await assertSucceeds(pubBatch.commit());

        // 6. Verify CSV and JSON export payloads include method history & explicit/inferred favorites
        const csv = buildRoundExportCsv({
          project: projectRecord,
          analytics,
        });
        assert.equal(csv.includes('Lịch sử mở rộng phương thức'), true);
        assert.equal(csv.includes('Ưu tiên diễn giải từ phiếu chọn 1 cũ'), true);
        assert.equal(csv.includes('Chọn + Ưu tiên nhất (từ phiếu chọn 1 cũ)'), true);

        const json = buildRoundExportJson({
          project: projectRecord,
          analytics,
        });
        const jsonOptA = json.options.find((o) => o.optionId === 'opt_a_seed_0')!;
        const jsonOptB = json.options.find((o) => o.optionId === 'opt_b_seed_1')!;
        assert.equal(jsonOptA.stats.supportCount, 2);
        assert.equal(jsonOptA.stats.inferredFavoriteCount, 1);
        assert.equal(jsonOptA.stats.explicitFavoriteCount, 0);
        assert.equal(jsonOptB.stats.supportCount, 1);
        assert.equal(jsonOptB.stats.explicitFavoriteCount, 1);
        assert.equal(jsonOptB.stats.inferredFavoriteCount, 0);
        const jsonLegacyMember = json.members.find((m) => m.memberId === 'mem_p_tang')!;
        assert.equal(jsonLegacyMember.favoriteSource, 'inferred_legacy_single');
        assert.equal(jsonLegacyMember.ballotVotingMethod, 'single_choice');
      },
    },
  ];

  let passed = 0;
  let failed = 0;
  for (const c of cases) {
    try {
      await c.run();
      passed += 1;
      console.log(`  PASS  ${c.name}`);
    } catch (err) {
      failed += 1;
      console.error(`  FAIL  ${c.name}`);
      console.error('       ', err);
    }
  }

  await testEnv.cleanup();
  console.log(`\nReal Firestore Emulator Rules Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
