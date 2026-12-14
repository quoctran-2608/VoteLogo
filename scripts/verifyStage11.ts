import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BallotRecord,
  LogoOptionRecord,
  MemberRecord,
  OptionImageAsset,
  VotingRoundRecord,
} from '../src/types';
import {
  buildOptionImageKey,
  buildOptionImageKeys,
  hasNewRoundContentSinceLastVote,
  hasOptionNewImages,
  isNewlyAddedOptionSinceVote,
  validateSelectiveOptionImageUpdate,
} from '../src/utils/optionSelectiveLock';
import { computeRoundAnalytics } from '../src/utils/resultsAnalytics';
import { getNextOptionCode } from '../src/utils/validation';
import {
  applyToggleOptionSelection,
  buildBallotSubmissionPayload,
  hydrateDraftFromBallot,
  reconcileDraftWithRound,
} from '../src/utils/votingDraft';

function makeImage(
  optIdx: number,
  imgIdx: number,
  overrides: Partial<OptionImageAsset> = {}
): OptionImageAsset {
  return {
    id: `img_${optIdx}_${imgIdx}`,
    secureUrl: `https://res.cloudinary.com/demo/image/upload/v100/votelogo/opt_${optIdx}_img_${imgIdx}.png`,
    publicId: `votelogo/opt_${optIdx}_img_${imgIdx}`,
    version: 100,
    width: 1200,
    height: 1200,
    bytes: 245000,
    format: 'png',
    caption: `Biến thể ${imgIdx + 1}`,
    isCover: imgIdx === 0,
    sortOrder: imgIdx,
    createdAtMs: 1_700_000_000_000 + optIdx * 1000 + imgIdx,
    ...overrides,
  };
}

function make20OptionsFixture(): LogoOptionRecord[] {
  const options: LogoOptionRecord[] = [];
  for (let i = 0; i < 20; i += 1) {
    const code = String.fromCharCode(65 + i); // A..T
    const imageCount = i === 9 ? 7 : (i % 4) + 1; // Option J has 7 images, matching real production scenario
    const images = Array.from({ length: imageCount }, (_, j) => makeImage(i, j));
    options.push({
      optionId: `opt_${code.toLowerCase()}_${String(i + 1).padStart(2, '0')}`,
      projectId: 'bang-ha-den-giac-ngo',
      roundId: 'round_01',
      code,
      conceptName: `Phương án thiết kế ${code}`,
      description: `Mô tả chi tiết cho phương án ${code}`,
      coverImageUrl: images[0].secureUrl,
      coverPublicId: images[0].publicId,
      images,
      imageCount: images.length,
      imageKeys: buildOptionImageKeys(images),
      lastImageAddedAtMs: null,
      sortOrder: i,
      active: true,
      clonedFromOptionId: '',
      createdByUid: 'admin_uid_1',
      createdAtMs: 1_700_000_000_000 + i * 100,
      updatedAtMs: 1_700_000_000_000 + i * 100,
    });
  }
  return options;
}

function makeRoundFixture(
  options: LogoOptionRecord[],
  hasResponses: boolean
): VotingRoundRecord {
  const activeOptionIds = options
    .filter((o) => o.active && o.images.length >= 1)
    .map((o) => o.optionId);
  return {
    roundId: 'round_01',
    projectId: 'bang-ha-den-giac-ngo',
    roundNumber: 1,
    name: 'Vòng 1 — Chọn phương án chính',
    instructions: 'Mời quý vị chọn các phương án phù hợp.',
    votingMethod: 'multiple_with_favorite',
    maxSelections: 3,
    status: 'open',
    deadlineAtMs: null,
    validOptionCount: activeOptionIds.length,
    activeOptionIds,
    hasResponses,
    firstBallotMemberId: hasResponses ? 'mem_01' : '',
    clonedFromRoundId: '',
    openedAtMs: 1_700_000_010_000,
    closedAtMs: null,
    publishMode: 'private',
    publishedAtMs: null,
    lastContentUpdatedAtMs: null,
    votingMethodChangedAtMs: null,
    votingMethodHistory: [],
    approval: null,
    createdByUid: 'admin_uid_1',
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_010_000,
  };
}

function makeMembersFixture(): MemberRecord[] {
  return Array.from({ length: 5 }, (_, idx) => ({
    memberId: `mem_0${idx + 1}`,
    displayName: `Phật tử ${idx + 1}`,
    normalizedName: `phat tu ${idx + 1}`,
    isPreset: true,
    sortOrder: idx,
    active: true,
    createdByUid: 'admin_uid_1',
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_000_000,
  }));
}

function makeBallotsFixture(options: LogoOptionRecord[]): BallotRecord[] {
  const optA = options[0].optionId;
  const optJ = options[9].optionId;
  const optS = options[18].optionId;
  return [
    {
      ballotId: 'round_01__mem_01',
      projectId: 'bang-ha-den-giac-ngo',
      roundId: 'round_01',
      memberId: 'mem_01',
      memberName: 'Phật tử 1',
      ownerUid: 'anon_1',
      votingMethod: 'multiple_with_favorite',
      participationState: 'voted',
      noneSelected: false,
      selectedOptionIds: [optA, optJ],
      favoriteOptionId: optJ,
      top3Rankings: ['', '', ''],
      logoComments: { [optJ]: 'Ánh sáng rất thanh thoát.' },
      generalComment: 'Rất ấn tượng với các phương án.',
      weight: 1,
      submittedAtMs: 1_700_001_000_000,
      updatedAtMs: 1_700_001_000_000,
    },
    {
      ballotId: 'round_01__mem_02',
      projectId: 'bang-ha-den-giac-ngo',
      roundId: 'round_01',
      memberId: 'mem_02',
      memberName: 'Phật tử 2',
      ownerUid: 'anon_2',
      votingMethod: 'multiple_with_favorite',
      participationState: 'voted',
      noneSelected: false,
      selectedOptionIds: [optS],
      favoriteOptionId: optS,
      top3Rankings: ['', '', ''],
      logoComments: { [optS]: 'Bố cục rõ ràng.' },
      generalComment: '',
      weight: 1,
      submittedAtMs: 1_700_001_100_000,
      updatedAtMs: 1_700_001_100_000,
    },
    {
      ballotId: 'round_01__mem_03',
      projectId: 'bang-ha-den-giac-ngo',
      roundId: 'round_01',
      memberId: 'mem_03',
      memberName: 'Phật tử 3',
      ownerUid: 'anon_3',
      votingMethod: 'multiple_with_favorite',
      participationState: 'none_suitable',
      noneSelected: true,
      selectedOptionIds: [],
      favoriteOptionId: '',
      top3Rankings: ['', '', ''],
      logoComments: {},
      generalComment: 'Đề nghị bổ sung thêm biến thể tối giản.',
      weight: 1,
      submittedAtMs: 1_700_001_200_000,
      updatedAtMs: 1_700_001_200_000,
    },
  ];
}

// Mirrors Stage 11 Firestore Security Rules predicates for automated unit verification
const CONTENT_BOUND_KEY_RE = /^[^|]+\|[^|]+\|https:\/\/.+$/;
const SERVER_TIME = 1_700_005_000_000;

function affectedKeys(
  prev: Record<string, unknown>,
  next: Record<string, unknown>
): string[] {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  const diff: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) {
      diff.push(key);
    }
  }
  return diff;
}

function evalIsValidOptionOrderUpdate(
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
  requestTime: number
): boolean {
  const diff = affectedKeys(prev, next);
  const allowed = new Set(['sortOrder', 'updatedAt']);
  return (
    diff.every((k) => allowed.has(k)) &&
    typeof next.sortOrder === 'number' &&
    next.sortOrder >= 0 &&
    next.sortOrder <= 500 &&
    next.updatedAt === requestTime
  );
}

function evalIsValidRoundOptionExpansion(
  prevRound: Record<string, unknown>,
  nextRound: Record<string, unknown>,
  optionsAfter: Map<string, Record<string, unknown>>,
  requestTime: number
): boolean {
  const diff = affectedKeys(prevRound, nextRound);
  const allowed = new Set([
    'activeOptionIds',
    'validOptionCount',
    'lastContentUpdatedAt',
    'updatedAt',
  ]);
  if (prevRound.status !== 'open' || nextRound.status !== 'open') return false;
  if (!diff.every((k) => allowed.has(k))) return false;
  if (!Array.isArray(nextRound.activeOptionIds)) return false;
  const prevIds = Array.isArray(prevRound.activeOptionIds)
    ? (prevRound.activeOptionIds as string[])
    : [];
  const nextIds = nextRound.activeOptionIds as string[];
  if (nextIds.length < 1 || nextIds.length > 50) return false;
  if (new Set(nextIds).size !== nextIds.length) return false;
  if (!prevIds.every((id) => nextIds.includes(id))) return false;
  if (
    !(
      nextIds.length === prevIds.length + 1 ||
      (prevIds.length === 0 && nextIds.length >= 1)
    )
  ) {
    return false;
  }
  if (nextRound.validOptionCount !== nextIds.length) return false;
  if (nextRound.lastContentUpdatedAt !== requestTime) return false;
  if (nextRound.updatedAt !== requestTime) return false;

  const addedId = nextIds[nextIds.length - 1];
  if (prevIds.includes(addedId)) return false;
  const addedOpt = optionsAfter.get(addedId);
  if (!addedOpt) return false;
  return (
    addedOpt.optionId === addedId &&
    addedOpt.projectId === prevRound.projectId &&
    addedOpt.roundId === prevRound.roundId &&
    addedOpt.active === true &&
    Array.isArray(addedOpt.images) &&
    addedOpt.images.length >= 1
  );
}

function evalIsValidSelectiveOptionUpdate(
  prev: LogoOptionRecord,
  next: Record<string, unknown>,
  requestTime: number
): boolean {
  const prevMap = prev as unknown as Record<string, unknown>;
  const diff = affectedKeys(prevMap, next);
  const allowed = new Set([
    'conceptName',
    'description',
    'images',
    'imageCount',
    'imageKeys',
    'lastImageAddedAt',
    'updatedAt',
  ]);
  if (!diff.every((k) => allowed.has(k))) return false;
  if (
    next.coverImageUrl !== prev.coverImageUrl ||
    next.coverPublicId !== prev.coverPublicId
  ) {
    return false;
  }
  const nextImgs = next.images as OptionImageAsset[];
  if (!Array.isArray(nextImgs)) return false;
  if (nextImgs.length < prev.images.length || nextImgs.length > 20) return false;

  const imagesUnchanged =
    JSON.stringify(nextImgs) === JSON.stringify(prev.images);
  if (!imagesUnchanged) {
    const nextKeys = next.imageKeys as string[];
    if (
      !Array.isArray(nextKeys) ||
      nextKeys.length !== nextImgs.length ||
      new Set(nextKeys).size !== nextKeys.length
    ) {
      return false;
    }
    const anchors = [
      nextImgs[0],
      ...(nextImgs.length >= 3 ? [nextImgs[Math.floor(nextImgs.length / 2)]] : []),
      ...(nextImgs.length >= 2 ? [nextImgs[nextImgs.length - 1]] : []),
    ];
    if (!anchors.every((img) => nextKeys.includes(buildOptionImageKey(img)))) {
      return false;
    }
    const hadContentBound =
      prev.imageKeys.length > 0 && CONTENT_BOUND_KEY_RE.test(prev.imageKeys[0]);
    if (hadContentBound) {
      if (!prev.imageKeys.every((k) => nextKeys.includes(k))) return false;
    } else if (prev.images.length > 0) {
      const legacyAnchors = [
        prev.images[0],
        ...(prev.images.length >= 3
          ? [prev.images[Math.floor(prev.images.length / 2)]]
          : []),
        ...(prev.images.length >= 2 ? [prev.images[prev.images.length - 1]] : []),
      ];
      if (
        !legacyAnchors.every((img) =>
          nextKeys.includes(buildOptionImageKey(img))
        )
      ) {
        return false;
      }
    }
  }

  if (nextImgs.length > prev.images.length) {
    if (next.lastImageAddedAt !== requestTime) return false;
  } else {
    if ((next.lastImageAddedAt ?? null) !== (prev.lastImageAddedAtMs ?? null)) {
      return false;
    }
  }
  return next.updatedAt === requestTime;
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log('=== VoteLogo Stage 11 Verification Suite (20-Option Multi-Image Dataset) ===');

test('0. firestore.rules on disk contains Stage 11 functions and removes legacy post-response blocks', () => {
  const rulesText = fs.readFileSync(
    path.resolve(process.cwd(), 'firestore.rules'),
    'utf8'
  );
  assert.match(rulesText, /function isValidOptionOrderUpdate\(prev, next\)/);
  assert.match(rulesText, /function isValidRoundOptionExpansion\(projectId, roundId, prev, next\)/);
  assert.match(rulesText, /function isAllowedOptionCreate\(projectId, roundId, optionId, next\)/);
  assert.match(rulesText, /function imageContentKey\(img\)/);
  assert.match(rulesText, /'lastContentUpdatedAt'/);
  assert.doesNotMatch(
    rulesText,
    /&& !safeHasResponses\(getAfter\(\/databases\/\$\(database\)\/documents\/projects\/\$\(projectId\)\/rounds\/\$\(roundId\)\)\.data\);/
  );
});

test('1. Reorder options BEFORE responses (hasResponses == false) passes lightweight rule & keeps codes/IDs intact', () => {
  const options = make20OptionsFixture();
  const prevJ = { ...options[9], updatedAt: 1_700_000_000_900 };
  const prevS = { ...options[18], updatedAt: 1_700_000_001_800 };
  const nextJ = { ...prevJ, sortOrder: prevS.sortOrder, updatedAt: SERVER_TIME };
  const nextS = { ...prevS, sortOrder: prevJ.sortOrder, updatedAt: SERVER_TIME };

  assert.equal(evalIsValidOptionOrderUpdate(prevJ, nextJ, SERVER_TIME), true);
  assert.equal(evalIsValidOptionOrderUpdate(prevS, nextS, SERVER_TIME), true);
  assert.equal(nextJ.code, 'J');
  assert.equal(nextS.code, 'S');
  assert.equal(nextJ.sortOrder, 18);
  assert.equal(nextS.sortOrder, 9);
});

test('2. Reorder options AFTER responses (hasResponses == true) + consecutive rapid swaps + duplicate sortOrder tie-break', () => {
  const options = make20OptionsFixture();
  // Simulate duplicate sortOrder tie-break across 20 options (e.g. legacy imported options all at sortOrder 5)
  options[9].sortOrder = 5;
  options[10].sortOrder = 5;
  options[11].sortOrder = 5;

  // Single atomic normalization sets sortOrder = idx for all 20 options; every op passes lightweight isValidOptionOrderUpdate
  const normalized = options.map((opt, idx) => {
    const prev = { ...opt, updatedAt: 1_700_000_000_000 };
    const next = { ...prev, sortOrder: idx, updatedAt: SERVER_TIME };
    assert.equal(evalIsValidOptionOrderUpdate(prev, next, SERVER_TIME), true);
    return { ...opt, sortOrder: idx };
  });

  // 3 consecutive swaps on 20-option round after hasResponses == true
  for (let step = 0; step < 3; step += 1) {
    const a = normalized[step];
    const b = normalized[step + 1];
    const prevA = { ...a, updatedAt: SERVER_TIME - 10 };
    const prevB = { ...b, updatedAt: SERVER_TIME - 10 };
    const nextA = { ...prevA, sortOrder: b.sortOrder, updatedAt: SERVER_TIME };
    const nextB = { ...prevB, sortOrder: a.sortOrder, updatedAt: SERVER_TIME };
    assert.equal(evalIsValidOptionOrderUpdate(prevA, nextA, SERVER_TIME), true);
    assert.equal(evalIsValidOptionOrderUpdate(prevB, nextB, SERVER_TIME), true);
    normalized[step] = { ...b, sortOrder: a.sortOrder };
    normalized[step + 1] = { ...a, sortOrder: b.sortOrder };
  }
  // Option A moved from index 0 -> index 3; codes never renumbered
  assert.equal(normalized[3].code, 'A');
  assert.equal(normalized[0].code, 'B');
  assert.equal(normalized[1].code, 'C');
  assert.equal(normalized[2].code, 'D');
});

test('3. Adversarial #23: piggybacking active/code/coverImageUrl onto sortOrder reorder is DENIED', () => {
  const options = make20OptionsFixture();
  const prevA = { ...options[0], updatedAt: 1_700_000_000_000 };
  const attack = { ...prevA, sortOrder: 4, active: false, code: 'Z', updatedAt: SERVER_TIME };
  assert.equal(evalIsValidOptionOrderUpdate(prevA, attack, SERVER_TIME), false);
});

test('4. Add new option (Code U) AFTER responses (hasResponses == true) passes atomic isValidRoundOptionExpansion', () => {
  const options = make20OptionsFixture();
  const round = makeRoundFixture(options, true);
  const nextCode = getNextOptionCode(options.map((o) => o.code));
  assert.equal(nextCode, 'U');

  const newImg = makeImage(20, 0);
  const newOpt: LogoOptionRecord = {
    optionId: 'opt_u_21',
    projectId: round.projectId,
    roundId: round.roundId,
    code: 'U',
    conceptName: 'Phương án bổ sung U',
    description: 'Biến thể mới bổ sung giữa vòng.',
    coverImageUrl: newImg.secureUrl,
    coverPublicId: newImg.publicId,
    images: [newImg],
    imageCount: 1,
    imageKeys: buildOptionImageKeys([newImg]),
    lastImageAddedAtMs: null,
    sortOrder: 20,
    active: true,
    clonedFromOptionId: '',
    createdByUid: 'admin_uid_1',
    createdAtMs: SERVER_TIME,
    updatedAtMs: SERVER_TIME,
  };

  const optionsAfter = new Map<string, Record<string, unknown>>();
  for (const opt of [...options, newOpt]) {
    optionsAfter.set(opt.optionId, opt as unknown as Record<string, unknown>);
  }

  const prevRoundDoc = {
    ...round,
    lastContentUpdatedAt: null,
    updatedAt: 1_700_000_010_000,
  };
  const nextRoundDoc = {
    ...prevRoundDoc,
    activeOptionIds: [...round.activeOptionIds, newOpt.optionId],
    validOptionCount: 21,
    lastContentUpdatedAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  };

  assert.equal(
    evalIsValidRoundOptionExpansion(prevRoundDoc, nextRoundDoc, optionsAfter, SERVER_TIME),
    true
  );
  assert.equal(nextRoundDoc.activeOptionIds.length, 21);
  assert.equal(nextRoundDoc.validOptionCount, 21);
});

test('5. Adversarial #24, #25, #26: dropping old ID, phantom optionId, resetting hasResponses or changing votingMethod are DENIED', () => {
  const options = make20OptionsFixture();
  const round = makeRoundFixture(options, true);
  const prevRoundDoc = {
    ...round,
    lastContentUpdatedAt: null,
    updatedAt: 1_700_000_010_000,
  };

  const newImg = makeImage(20, 0);
  const validNewOpt = {
    optionId: 'opt_u_21',
    projectId: round.projectId,
    roundId: round.roundId,
    active: true,
    images: [newImg],
  };
  const optionsAfter = new Map<string, Record<string, unknown>>([
    ['opt_u_21', validNewOpt],
  ]);

  // #24: drop opt_a_01 while adding opt_u_21
  const attackDrop = {
    ...prevRoundDoc,
    activeOptionIds: [...round.activeOptionIds.slice(1), 'opt_u_21'],
    validOptionCount: 20,
    lastContentUpdatedAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  };
  assert.equal(
    evalIsValidRoundOptionExpansion(prevRoundDoc, attackDrop, optionsAfter, SERVER_TIME),
    false
  );

  // #25: append phantom optionId not existing in optionsAfter
  const attackPhantom = {
    ...prevRoundDoc,
    activeOptionIds: [...round.activeOptionIds, 'opt_phantom_99'],
    validOptionCount: 21,
    lastContentUpdatedAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  };
  assert.equal(
    evalIsValidRoundOptionExpansion(prevRoundDoc, attackPhantom, optionsAfter, SERVER_TIME),
    false
  );

  // #26: reset hasResponses or alter votingMethod
  const attackReset = {
    ...prevRoundDoc,
    activeOptionIds: [...round.activeOptionIds, 'opt_u_21'],
    validOptionCount: 21,
    hasResponses: false,
    votingMethod: 'single_choice',
    lastContentUpdatedAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  };
  assert.equal(
    evalIsValidRoundOptionExpansion(prevRoundDoc, attackReset, optionsAfter, SERVER_TIME),
    false
  );
});

test('6. Append supplemental images AFTER responses & content-bound imageKeys blocks secureUrl swap/deletion', () => {
  const options = make20OptionsFixture();
  const optJ = options[9]; // 7 images
  assert.equal(optJ.images.length, 7);
  assert.match(optJ.imageKeys[0], /^img_9_0\|votelogo\/opt_9_img_0\|https:\/\//);

  // Valid append: add 8th image + edit caption on 1st image
  const appendedImg = makeImage(9, 7, { isCover: false, caption: 'Mockup nền tối' });
  const validNextImgs = [
    { ...optJ.images[0], caption: 'Logo chính (đã sửa chính tả)' },
    ...optJ.images.slice(1),
    appendedImg,
  ];
  const checkOk = validateSelectiveOptionImageUpdate(optJ, validNextImgs);
  assert.equal(checkOk.ok, true);
  if (checkOk.ok) {
    assert.equal(checkOk.addedCount, 1);
    assert.equal(checkOk.images.length, 8);
    assert.equal(checkOk.coverImageUrl, optJ.coverImageUrl);
    assert.equal(checkOk.images[7].addedAfterResponses, true);
    assert.equal(checkOk.images[7].isCover, false);

    const ruleOk = evalIsValidSelectiveOptionUpdate(
      optJ,
      {
        ...optJ,
        images: checkOk.images,
        imageCount: checkOk.images.length,
        imageKeys: checkOk.imageKeys,
        lastImageAddedAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      },
      SERVER_TIME
    );
    assert.equal(ruleOk, true);
  }

  // Attack A: silently replace secureUrl while keeping identical id + publicId
  const swappedUrlImgs = [
    {
      ...optJ.images[0],
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/v999/hijacked.png',
    },
    ...optJ.images.slice(1),
  ];
  const checkSwap = validateSelectiveOptionImageUpdate(optJ, swappedUrlImgs);
  assert.equal(checkSwap.ok, false);

  // Rules-level check for content-bound swap attack (forging mismatched key or changing URL)
  const ruleSwapAttack = evalIsValidSelectiveOptionUpdate(
    optJ,
    {
      ...optJ,
      images: swappedUrlImgs,
      imageCount: swappedUrlImgs.length,
      imageKeys: buildOptionImageKeys(swappedUrlImgs),
      lastImageAddedAt: null,
      updatedAt: SERVER_TIME,
    },
    SERVER_TIME
  );
  assert.equal(ruleSwapAttack, false);

  // Attack B: shrink/delete an existing image
  const checkShrink = validateSelectiveOptionImageUpdate(optJ, optJ.images.slice(0, 6));
  assert.equal(checkShrink.ok, false);
});

test('7. Old ballots, analytics denominator, counts & percentages remain 100% preserved after adding Option U and reordering', () => {
  const optionsBefore = make20OptionsFixture();
  const roundBefore = makeRoundFixture(optionsBefore, true);
  const members = makeMembersFixture();
  const ballots = makeBallotsFixture(optionsBefore);

  const analyticsBefore = computeRoundAnalytics({
    round: roundBefore,
    options: optionsBefore,
    ballots,
    members,
  });

  // Admin adds Option U AND swaps Option A <-> Option S display order
  const newImg = makeImage(20, 0);
  const optU: LogoOptionRecord = {
    optionId: 'opt_u_21',
    projectId: roundBefore.projectId,
    roundId: roundBefore.roundId,
    code: 'U',
    conceptName: 'Phương án U mới',
    description: '',
    coverImageUrl: newImg.secureUrl,
    coverPublicId: newImg.publicId,
    images: [newImg],
    imageCount: 1,
    imageKeys: buildOptionImageKeys([newImg]),
    lastImageAddedAtMs: null,
    sortOrder: 20,
    active: true,
    clonedFromOptionId: '',
    createdByUid: 'admin_uid_1',
    createdAtMs: SERVER_TIME,
    updatedAtMs: SERVER_TIME,
  };

  const optionsAfter = optionsBefore.map((o) => {
    if (o.code === 'A') return { ...o, sortOrder: 18 };
    if (o.code === 'S') return { ...o, sortOrder: 0 };
    return o;
  });
  optionsAfter.push(optU);

  const roundAfter: VotingRoundRecord = {
    ...roundBefore,
    activeOptionIds: [...roundBefore.activeOptionIds, optU.optionId],
    validOptionCount: 21,
    lastContentUpdatedAtMs: SERVER_TIME,
  };

  const analyticsAfter = computeRoundAnalytics({
    round: roundAfter,
    options: optionsAfter,
    ballots,
    members,
  });

  // Denominator & participation stats strictly unchanged
  assert.equal(
    analyticsAfter.summary.supportDenominator,
    analyticsBefore.summary.supportDenominator
  );
  assert.equal(analyticsAfter.summary.votedCount, analyticsBefore.summary.votedCount);
  assert.equal(
    analyticsAfter.summary.noneSuitableCount,
    analyticsBefore.summary.noneSuitableCount
  );
  assert.equal(
    analyticsAfter.summary.totalCommentsCount,
    analyticsBefore.summary.totalCommentsCount
  );

  // Every prior option's vote count, favorite count, percent, and comment count strictly identical
  for (const prevStat of analyticsBefore.optionsByFixedOrder) {
    const nextStat = analyticsAfter.optionsByFixedOrder.find(
      (s) => s.option.optionId === prevStat.option.optionId
    );
    assert.ok(nextStat, `Option ${prevStat.option.optionId} must still exist`);
    assert.equal(nextStat.supportCount, prevStat.supportCount);
    assert.equal(nextStat.supportPercent, prevStat.supportPercent);
    assert.equal(nextStat.favoriteCount, prevStat.favoriteCount);
    assert.equal(nextStat.commentCount, prevStat.commentCount);
  }

  // Newly added Option U starts cleanly at 0 votes, 0%, 0 comments
  const statU = analyticsAfter.optionsByFixedOrder.find(
    (s) => s.option.optionId === 'opt_u_21'
  );
  assert.ok(statU);
  assert.equal(statU.supportCount, 0);
  assert.equal(statU.supportPercent, 0);
  assert.equal(statU.favoriteCount, 0);
  assert.equal(statU.commentCount, 0);
});

test('8. Prior voter can inspect new-content notice and edit their old ballot to include new Option U without losing prior selections', () => {
  const options = make20OptionsFixture();
  const round = makeRoundFixture(options, true);
  const ballots = makeBallotsFixture(options);
  const oldBallot = ballots[0]; // mem_01 voted at 1_700_001_000_000 for [opt_a_01, opt_j_10]

  // Before new content: notice is hidden
  assert.equal(
    hasNewRoundContentSinceLastVote(round, options, oldBallot.updatedAtMs),
    false
  );

  // Admin adds Option U at SERVER_TIME (after oldBallot.updatedAtMs)
  const newImg = makeImage(20, 0);
  const optU: LogoOptionRecord = {
    ...options[0],
    optionId: 'opt_u_21',
    code: 'U',
    images: [newImg],
    imageCount: 1,
    imageKeys: buildOptionImageKeys([newImg]),
    lastImageAddedAtMs: null,
    sortOrder: 20,
    createdAtMs: SERVER_TIME,
    updatedAtMs: SERVER_TIME,
  };
  const nextOptions = [...options, optU];
  const nextRound: VotingRoundRecord = {
    ...round,
    activeOptionIds: [...round.activeOptionIds, 'opt_u_21'],
    validOptionCount: 21,
    lastContentUpdatedAtMs: SERVER_TIME,
  };

  // Notice shows for mem_01, and Option U is marked "Mới"
  assert.equal(
    hasNewRoundContentSinceLastVote(nextRound, nextOptions, oldBallot.updatedAtMs),
    true
  );
  assert.equal(isNewlyAddedOptionSinceVote(optU, oldBallot.updatedAtMs), true);
  assert.equal(
    isNewlyAddedOptionSinceVote(options[0], oldBallot.updatedAtMs),
    false
  );

  // Hydrate old ballot -> reconcile against 21 active options -> toggle Option U -> build payload
  const hydrated = hydrateDraftFromBallot(oldBallot);
  const validIds = new Set(nextRound.activeOptionIds);
  const reconciled = reconcileDraftWithRound(
    hydrated,
    validIds,
    nextRound.votingMethod,
    nextRound.maxSelections
  );
  assert.deepEqual(reconciled.selectedOptionIds, ['opt_a_01', 'opt_j_10']);

  const toggled = applyToggleOptionSelection(
    reconciled,
    'opt_u_21',
    nextRound.votingMethod,
    nextRound.maxSelections
  );
  assert.deepEqual(toggled.draft.selectedOptionIds, [
    'opt_a_01',
    'opt_j_10',
    'opt_u_21',
  ]);

  const built = buildBallotSubmissionPayload({
    draft: toggled.draft,
    round: nextRound,
    member: { memberId: 'mem_01', displayName: 'Phật tử 1' },
    ownerUid: 'anon_1',
    validOptionIds: validIds,
  });
  assert.equal(built.ok, true);
  if (built.ok) {
    assert.deepEqual(built.payload.selectedOptionIds, [
      'opt_a_01',
      'opt_j_10',
      'opt_u_21',
    ]);
    assert.equal(built.payload.favoriteOptionId, 'opt_j_10');
    assert.equal(
      built.payload.logoComments.opt_j_10,
      'Ánh sáng rất thanh thoát.'
    );
  }

  // Once voter updates ballot at SERVER_TIME + 5000, notice disappears automatically
  const updatedVoterTime = SERVER_TIME + 5000;
  assert.equal(
    hasNewRoundContentSinceLastVote(nextRound, nextOptions, updatedVoterTime),
    false
  );
  assert.equal(isNewlyAddedOptionSinceVote(optU, updatedVoterTime), false);

  // If Admin later appends a supplemental image to Option J at SERVER_TIME + 9000, notice reappears!
  const optJWithNewImg: LogoOptionRecord = {
    ...options[9],
    lastImageAddedAtMs: SERVER_TIME + 9000,
  };
  const optionsWithImg = nextOptions.map((o) =>
    o.optionId === optJWithNewImg.optionId ? optJWithNewImg : o
  );
  assert.equal(
    hasNewRoundContentSinceLastVote(nextRound, optionsWithImg, updatedVoterTime),
    true
  );
  assert.equal(hasOptionNewImages(optJWithNewImg, updatedVoterTime), true);
});

console.log(`\nAll ${passed} Stage 11 verification tests PASSED.`);
