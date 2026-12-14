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

const PROJECT_ID = 'demo-votelogo-rules-test';
const ADMIN_UID = 'admin_google_uid_001';
const MEMBER_UID = 'anon_member_uid_001';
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
