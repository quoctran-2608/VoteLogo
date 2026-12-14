import type {
  DesignApprovalDecision,
  LogoOptionRecord,
  ProjectRecord,
  PublishedGeneralFeedback,
  PublishedLogoFeedback,
  PublishedMatrixRow,
  PublishedOptionStat,
  PublishedResultsDetailedRecord,
  PublishedResultsSummaryRecord,
  PublishMode,
  VotingRoundRecord,
} from '../types';
import {
  formatPercentVi,
  type MatrixCell,
  type MatrixMemberRow,
  type MemberFeedbackGroup,
  type OptionAnalyticsRow,
  type RoundAnalyticsResult,
} from './resultsAnalytics';
import {
  APPROVAL_STATUS_META,
  formatTimestampLabel,
  PARTICIPATION_STATUS_LABELS,
  PUBLISH_MODE_META,
  ROUND_STATUS_LABELS,
  toAsciiSlug,
  VOTING_METHOD_META,
} from './validation';

export const JSON_IMAGE_STORAGE_NOTICE =
  'Các URL Cloudinary trong tệp JSON này chỉ là metadata và đường dẫn hiển thị tham khảo, KHÔNG phải bản sao lưu tệp ảnh gốc. Vui lòng lưu trữ riêng tệp thiết kế gốc (AI/SVG/PNG/JPG) tại kho lưu trữ nội bộ.';

/**
 * Prevents spreadsheet CSV formula injection (DDE / Excel / Sheets / Calc).
 * Prefixes cells beginning with =, +, -, @, Tab (\t), or CR (\r) — even after
 * leading spaces — with a single quote ('), then applies RFC 4180 CSV escaping.
 */
export function sanitizeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw);
  // Normalize CRLF/CR inside multi-line comments to LF for clean spreadsheet import
  str = str.replace(/\r\n/g, '\n');

  const leadingDangerous = /^[=+\-@\t\r]/;
  const trimmedDangerous = /^[ \u00A0]*[=+\-@\t\r]/;
  if (leadingDangerous.test(str) || trimmedDangerous.test(str)) {
    str = `'${str}`;
  }

  const needsQuotes =
    str.includes(',') ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r');

  if (needsQuotes) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function encodeCsvRow(cells: unknown[]): string {
  return cells.map((cell) => sanitizeCsvCell(cell)).join(',');
}

function formatRankExport(
  rank: number | null,
  isTied: boolean,
  hasVotes: boolean
): string {
  if (!hasVotes || rank === null) return 'Chưa có phiếu';
  return isTied ? `Đồng hạng ${rank}` : `Hạng ${rank}`;
}

/**
 * Generates a UTF-8 BOM CSV export for a single round containing:
 * 1. Round metadata & Design Approval decision
 * 2. Participation summary KPIs
 * 3. Per-option analytics results
 * 4. Member-by-member selections & comments
 */
export function buildRoundExportCsv(params: {
  project: ProjectRecord;
  analytics: RoundAnalyticsResult;
  exportedAtIso?: string;
}): string {
  const { project, analytics } = params;
  const { round, summary, optionsByPrimaryRank, optionsByFixedOrder, matrixRows } =
    analytics;
  const exportedAtIso = params.exportedAtIso ?? new Date().toISOString();
  const approval = round.approval;
  const hasVotes = summary.supportDenominator > 0;

  const lines: string[] = [];

  // Section 1: Round & Approval Decision
  lines.push(encodeCsvRow(['PHẦN 1 — THÔNG TIN VÒNG & QUYẾT ĐỊNH PHÊ DUYỆT']));
  lines.push(encodeCsvRow(['Trường thông tin', 'Giá trị']));
  lines.push(encodeCsvRow(['Dự án', project.name]));
  lines.push(encodeCsvRow(['Mã dự án', project.projectId]));
  lines.push(encodeCsvRow(['Vòng bình chọn', `Vòng #${round.roundNumber} — ${round.name}`]));
  lines.push(encodeCsvRow(['Mã vòng', round.roundId]));
  lines.push(encodeCsvRow(['Phương thức bình chọn', VOTING_METHOD_META[round.votingMethod].label]));
  if (round.votingMethodHistory && round.votingMethodHistory.length > 0) {
    const latestChange =
      round.votingMethodHistory[round.votingMethodHistory.length - 1];
    lines.push(
      encodeCsvRow([
        'Lịch sử mở rộng phương thức',
        `${VOTING_METHOD_META[latestChange.fromMethod].label} → ${VOTING_METHOD_META[latestChange.toMethod].label}${round.votingMethodChangedAtMs ? ` (${formatTimestampLabel(round.votingMethodChangedAtMs)})` : ''}`,
      ])
    );
  }
  lines.push(encodeCsvRow(['Trạng thái vòng', ROUND_STATUS_LABELS[round.status]]));
  lines.push(encodeCsvRow(['Chế độ công bố', PUBLISH_MODE_META[round.publishMode].label]));
  lines.push(
    encodeCsvRow([
      'Trạng thái phê duyệt',
      approval
        ? APPROVAL_STATUS_META[approval.status].label
        : APPROVAL_STATUS_META.undecided.label,
    ])
  );
  lines.push(
    encodeCsvRow([
      'Logo được phê duyệt',
      approval?.approvedOptionCode
        ? `Phương án ${approval.approvedOptionCode}${approval.approvedOptionName ? ` — ${approval.approvedOptionName}` : ''}`
        : '',
    ])
  );
  lines.push(encodeCsvRow(['Phiên bản thiết kế', approval?.version ?? '']));
  lines.push(encodeCsvRow(['Người phê duyệt', approval?.approverName ?? '']));
  lines.push(encodeCsvRow(['Ngày quyết định', approval?.decisionDate ?? '']));
  lines.push(encodeCsvRow(['Lý do / Ghi chú quyết định', approval?.reason ?? '']));
  lines.push(encodeCsvRow(['Thời điểm xuất dữ liệu (ISO)', exportedAtIso]));
  lines.push('');

  // Section 2: Participation KPIs
  lines.push(encodeCsvRow(['PHẦN 2 — TỔNG QUAN THAM GIA']));
  lines.push(encodeCsvRow(['Chỉ số', 'Số lượng', 'Ghi chú']));
  lines.push(encodeCsvRow(['Số người tham gia', summary.participatedCount, 'Đã gửi phiếu hoặc góp ý']));
  lines.push(encodeCsvRow(['Số người đã chọn logo', summary.votedCount, 'Chọn hoặc xếp hạng ít nhất 1 logo']));
  lines.push(encodeCsvRow(['Số người chỉ góp ý', summary.commentOnlyCount, 'Không tính vào mẫu số tỷ lệ ủng hộ']));
  lines.push(encodeCsvRow(['Chưa có phương án phù hợp', summary.noneSuitableCount, `${formatPercentVi(summary.noneSuitablePercent)} trên mẫu số`]));
  lines.push(encodeCsvRow(['Số người chưa tham gia', summary.notParticipatedCount, 'Thành viên đang hiển thị chưa gửi phản hồi']));
  lines.push(encodeCsvRow(['Mẫu số tỷ lệ ủng hộ', summary.supportDenominator, 'Đã chọn logo + Chưa có phương án phù hợp']));
  lines.push(
    encodeCsvRow([
      'Tổng số góp ý',
      summary.totalCommentsCount,
      `${summary.logoCommentsCount} góp ý theo logo + ${summary.generalCommentsCount} góp ý chung`,
    ])
  );
  lines.push('');

  // Section 3: Results by Logo Option
  lines.push(encodeCsvRow(['PHẦN 3 — KẾT QUẢ THỐNG KÊ THEO PHƯƠNG ÁN']));
  lines.push(
    encodeCsvRow([
      'Mã phương án',
      'Tên concept',
      'Xếp hạng chính',
      'Lượt ủng hộ',
      'Tỷ lệ ủng hộ',
      'Tổng điểm Top 3',
      'Lượt hạng 1 (3đ)',
      'Lượt hạng 2 (2đ)',
      'Lượt hạng 3 (1đ)',
      'Lượt ưu tiên nhất',
      'Ưu tiên xác nhận trực tiếp',
      'Ưu tiên diễn giải từ phiếu chọn 1 cũ',
      'Tỷ lệ ưu tiên nhất',
      'Xếp hạng ưu tiên nhất',
      'Số góp ý riêng',
      'URL ảnh đại diện (tham khảo)',
    ])
  );

  for (const row of optionsByPrimaryRank) {
    lines.push(
      encodeCsvRow([
        row.option.code,
        row.option.conceptName,
        formatRankExport(row.primaryRank, row.isPrimaryTied, hasVotes),
        row.supportCount,
        formatPercentVi(row.supportPercent),
        round.votingMethod === 'top_3_ranking' ? row.totalPoints : '',
        round.votingMethod === 'top_3_ranking' ? row.rank1Count : '',
        round.votingMethod === 'top_3_ranking' ? row.rank2Count : '',
        round.votingMethod === 'top_3_ranking' ? row.rank3Count : '',
        round.votingMethod === 'multiple_with_favorite' ? row.favoriteCount : '',
        round.votingMethod === 'multiple_with_favorite'
          ? row.explicitFavoriteCount
          : '',
        round.votingMethod === 'multiple_with_favorite'
          ? row.inferredFavoriteCount
          : '',
        round.votingMethod === 'multiple_with_favorite'
          ? formatPercentVi(row.favoritePercent)
          : '',
        round.votingMethod === 'multiple_with_favorite'
          ? formatRankExport(row.favoriteRank, row.isFavoriteTied, hasVotes)
          : '',
        row.commentCount,
        row.option.coverImageUrl,
      ])
    );
  }
  lines.push('');

  // Section 4: Members, Selections & Feedback
  lines.push(encodeCsvRow(['PHẦN 4 — CHI TIẾT THÀNH VIÊN, LỰA CHỌN & GÓP Ý']));
  const optionCodeHeaders = optionsByFixedOrder.map(
    ({ option }) => `Phương án ${option.code}`
  );
  lines.push(
    encodeCsvRow([
      'Thành viên',
      'Mã thành viên',
      'Trạng thái tham gia',
      ...optionCodeHeaders,
      'Tóm tắt lựa chọn',
      'Góp ý theo từng logo',
      'Góp ý chung',
      'Thời điểm cập nhật',
    ])
  );

  for (const memberRow of matrixRows) {
    const optionCellValues: string[] = [];
    const selectedLabels: string[] = [];
    const perLogoCommentsList: string[] = [];

    for (const { option } of optionsByFixedOrder) {
      const cell = memberRow.cellsByOptionId[option.optionId];
      if (!cell) {
        optionCellValues.push('');
        continue;
      }

      if (cell.comment) {
        perLogoCommentsList.push(`[PA ${option.code}]: ${cell.comment}`);
      }

      if (memberRow.participationState !== 'voted') {
        optionCellValues.push('');
        continue;
      }

      if (round.votingMethod === 'top_3_ranking') {
        if (cell.top3Rank !== null) {
          optionCellValues.push(`Hạng ${cell.top3Rank} (${cell.top3Points}đ)`);
          selectedLabels.push(`#${cell.top3Rank}: PA ${option.code}`);
        } else {
          optionCellValues.push('');
        }
      } else if (round.votingMethod === 'multiple_with_favorite') {
        if (cell.isFavorite) {
          const isInferred = cell.favoriteSource === 'inferred_legacy_single';
          optionCellValues.push(
            isInferred
              ? 'Chọn + Ưu tiên nhất (từ phiếu chọn 1 cũ)'
              : 'Chọn + Ưu tiên nhất'
          );
          selectedLabels.push(
            isInferred
              ? `PA ${option.code} (Ưu tiên từ phiếu chọn 1 cũ)`
              : `PA ${option.code} (Ưu tiên nhất)`
          );
        } else if (cell.selected) {
          optionCellValues.push('Chọn');
          selectedLabels.push(`PA ${option.code}`);
        } else {
          optionCellValues.push('');
        }
      } else if (cell.selected) {
        optionCellValues.push('Chọn');
        selectedLabels.push(`PA ${option.code}`);
      } else {
        optionCellValues.push('');
      }
    }

    const selectionSummary =
      memberRow.participationState === 'voted'
        ? selectedLabels.join('; ')
        : PARTICIPATION_STATUS_LABELS[memberRow.participationState];

    lines.push(
      encodeCsvRow([
        memberRow.displayName,
        memberRow.memberId,
        PARTICIPATION_STATUS_LABELS[memberRow.participationState],
        ...optionCellValues,
        selectionSummary,
        perLogoCommentsList.join(' | '),
        memberRow.generalComment,
        memberRow.updatedAtMs
          ? formatTimestampLabel(memberRow.updatedAtMs)
          : '',
      ])
    );
  }

  // Prepend UTF-8 BOM (\uFEFF) so Microsoft Excel opens Vietnamese diacritics cleanly
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export interface RoundExportJsonPayload {
  exportSchemaVersion: '1.0';
  exportedAtIso: string;
  imageStorageNotice: string;
  project: {
    projectId: string;
    slug: string;
    name: string;
    subtitle: string;
  };
  round: {
    roundId: string;
    roundNumber: number;
    name: string;
    instructions: string;
    votingMethod: VotingRoundRecord['votingMethod'];
    maxSelections: number | null;
    votingMethodChangedAtIso: string | null;
    votingMethodHistory: VotingRoundRecord['votingMethodHistory'];
    status: VotingRoundRecord['status'];
    publishMode: PublishMode;
    deadlineAtIso: string | null;
    openedAtIso: string | null;
    closedAtIso: string | null;
    publishedAtIso: string | null;
  };
  approval: DesignApprovalDecision | { status: 'undecided'; note: string };
  summary: RoundAnalyticsResult['summary'] & {
    sumOfSupportPercentages: number;
  };
  options: Array<{
    optionId: string;
    code: string;
    conceptName: string;
    description: string;
    active: boolean;
    sortOrder: number;
    coverImageUrl: string;
    coverPublicId: string;
    images: LogoOptionRecord['images'];
    stats: {
      supportCount: number;
      supportPercent: number;
      primaryRank: number | null;
      isPrimaryTied: boolean;
      rank1Count: number;
      rank2Count: number;
      rank3Count: number;
      totalPoints: number;
      favoriteCount: number;
      explicitFavoriteCount: number;
      inferredFavoriteCount: number;
      favoritePercent: number;
      favoriteRank: number | null;
      isFavoriteTied: boolean;
      commentCount: number;
    };
  }>;
  members: Array<{
    memberId: string;
    displayName: string;
    isHiddenMember: boolean;
    participationState: MatrixMemberRow['participationState'];
    ballotVotingMethod: MatrixMemberRow['ballotVotingMethod'];
    selectedOptionIds: string[];
    favoriteOptionId: string;
    favoriteSource: MatrixCell['favoriteSource'];
    top3Rankings: [string, string, string];
    logoComments: Record<string, string>;
    generalComment: string;
    submittedAtIso: string | null;
    updatedAtIso: string | null;
  }>;
  feedback: {
    byLogo: Array<{
      optionId: string;
      optionCode: string;
      optionConceptName: string;
      comments: Array<{
        memberId: string;
        memberName: string;
        participationState: string;
        selectionContext: string;
        comment: string;
        updatedAtIso: string | null;
      }>;
    }>;
    general: Array<{
      memberId: string;
      memberName: string;
      participationState: string;
      comment: string;
      updatedAtIso: string | null;
    }>;
  };
}

function msToIso(ms: number | null): string | null {
  return typeof ms === 'number' && Number.isFinite(ms)
    ? new Date(ms).toISOString()
    : null;
}

/**
 * Generates a structured JSON export containing metadata, Cloudinary image URLs
 * (explicitly annotated as references, NOT image file backups), analytics,
 * member selections, feedback, and design approval decision.
 */
export function buildRoundExportJson(params: {
  project: ProjectRecord;
  analytics: RoundAnalyticsResult;
  exportedAtIso?: string;
}): RoundExportJsonPayload {
  const { project, analytics } = params;
  const {
    round,
    summary,
    sumOfSupportPercentages,
    optionsByFixedOrder,
    matrixRows,
    feedbackByLogo,
    generalFeedback,
  } = analytics;

  return {
    exportSchemaVersion: '1.0',
    exportedAtIso: params.exportedAtIso ?? new Date().toISOString(),
    imageStorageNotice: JSON_IMAGE_STORAGE_NOTICE,
    project: {
      projectId: project.projectId,
      slug: project.slug,
      name: project.name,
      subtitle: project.subtitle,
    },
    round: {
      roundId: round.roundId,
      roundNumber: round.roundNumber,
      name: round.name,
      instructions: round.instructions,
      votingMethod: round.votingMethod,
      maxSelections: round.maxSelections,
      votingMethodChangedAtIso: msToIso(round.votingMethodChangedAtMs),
      votingMethodHistory: round.votingMethodHistory ?? [],
      status: round.status,
      publishMode: round.publishMode,
      deadlineAtIso: msToIso(round.deadlineAtMs),
      openedAtIso: msToIso(round.openedAtMs),
      closedAtIso: msToIso(round.closedAtMs),
      publishedAtIso: msToIso(round.publishedAtMs),
    },
    approval: round.approval ?? {
      status: 'undecided',
      note: 'Chưa ghi nhận quyết định phê duyệt từ người có thẩm quyền.',
    },
    summary: {
      ...summary,
      sumOfSupportPercentages,
    },
    options: optionsByFixedOrder.map((row) => ({
      optionId: row.option.optionId,
      code: row.option.code,
      conceptName: row.option.conceptName,
      description: row.option.description,
      active: row.option.active,
      sortOrder: row.option.sortOrder,
      coverImageUrl: row.option.coverImageUrl,
      coverPublicId: row.option.coverPublicId,
      images: row.option.images,
      stats: {
        supportCount: row.supportCount,
        supportPercent: row.supportPercent,
        primaryRank: row.primaryRank,
        isPrimaryTied: row.isPrimaryTied,
        rank1Count: row.rank1Count,
        rank2Count: row.rank2Count,
        rank3Count: row.rank3Count,
        totalPoints: row.totalPoints,
        favoriteCount: row.favoriteCount,
        explicitFavoriteCount: row.explicitFavoriteCount,
        inferredFavoriteCount: row.inferredFavoriteCount,
        favoritePercent: row.favoritePercent,
        favoriteRank: row.favoriteRank,
        isFavoriteTied: row.isFavoriteTied,
        commentCount: row.commentCount,
      },
    })),
    members: matrixRows.map((row) => {
      const selectedOptionIds: string[] = [];
      let favoriteOptionId = '';
      let favoriteSource: MatrixCell['favoriteSource'] = 'none';
      const top3Rankings: [string, string, string] = ['', '', ''];
      const logoComments: Record<string, string> = {};

      for (const { option } of optionsByFixedOrder) {
        const cell = row.cellsByOptionId[option.optionId];
        if (!cell) continue;
        if (cell.comment) {
          logoComments[option.optionId] = cell.comment;
        }
        if (row.participationState === 'voted') {
          if (round.votingMethod === 'top_3_ranking') {
            if (cell.top3Rank === 1) top3Rankings[0] = option.optionId;
            if (cell.top3Rank === 2) top3Rankings[1] = option.optionId;
            if (cell.top3Rank === 3) top3Rankings[2] = option.optionId;
          } else {
            if (cell.selected) selectedOptionIds.push(option.optionId);
            if (cell.isFavorite) {
              favoriteOptionId = option.optionId;
              favoriteSource = cell.favoriteSource;
            }
          }
        }
      }

      return {
        memberId: row.memberId,
        displayName: row.displayName,
        isHiddenMember: row.isHiddenMember,
        participationState: row.participationState,
        ballotVotingMethod: row.ballotVotingMethod,
        selectedOptionIds,
        favoriteOptionId,
        favoriteSource,
        top3Rankings,
        logoComments,
        generalComment: row.generalComment,
        submittedAtIso: msToIso(row.submittedAtMs),
        updatedAtIso: msToIso(row.updatedAtMs),
      };
    }),
    feedback: {
      byLogo: feedbackByLogo.map((group) => ({
        optionId: group.option.optionId,
        optionCode: group.option.code,
        optionConceptName: group.option.conceptName,
        comments: group.items.map((item) => ({
          memberId: item.memberId,
          memberName: item.memberName,
          participationState: item.participationState,
          selectionContext: item.selectionContext,
          comment: item.comment,
          updatedAtIso: msToIso(item.updatedAtMs),
        })),
      })),
      general: generalFeedback.map((item) => ({
        memberId: item.memberId,
        memberName: item.memberName,
        participationState: item.participationState,
        comment: item.comment,
        updatedAtIso: msToIso(item.updatedAtMs),
      })),
    },
  };
}

export function buildExportFilename(
  project: ProjectRecord,
  round: VotingRoundRecord,
  ext: 'csv' | 'json'
): string {
  const projSlug = toAsciiSlug(project.slug || project.name, 28);
  const roundSlug = toAsciiSlug(round.name, 24);
  const datePart = new Date().toISOString().slice(0, 10);
  return `ket-qua_${projSlug}_vong-${round.roundNumber}_${roundSlug}_${datePart}.${ext}`;
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ============================================================================
 * PUBLISHED RESULTS SNAPSHOT BUILDERS (Separated from Raw Ballots)
 * Strictly isolates summary (no identity/comments) from detailed (full matrix/comments).
 * ========================================================================== */

export function buildPublishedSummarySnapshot(params: {
  analytics: RoundAnalyticsResult;
  publishMode: PublishMode;
  approval: DesignApprovalDecision | null;
  publishedByUid: string;
}): Omit<PublishedResultsSummaryRecord, 'publishedAtMs' | 'updatedAtMs'> {
  const { analytics, publishMode, approval, publishedByUid } = params;
  const { round } = analytics;

  const options: PublishedOptionStat[] = analytics.optionsByFixedOrder
    .slice(0, 50)
    .map((row) => ({
      optionId: row.option.optionId,
      code: row.option.code,
      conceptName: row.option.conceptName,
      coverImageUrl: row.option.coverImageUrl,
      sortOrder: row.option.sortOrder,
      active: row.option.active,
      supportCount: row.supportCount,
      supportPercent: row.supportPercent,
      primaryRank: row.primaryRank,
      isPrimaryTied: row.isPrimaryTied,
      rank1Count: row.rank1Count,
      rank2Count: row.rank2Count,
      rank3Count: row.rank3Count,
      totalPoints: row.totalPoints,
      favoriteCount: row.favoriteCount,
      favoritePercent: row.favoritePercent,
      favoriteRank: row.favoriteRank,
      isFavoriteTied: row.isFavoriteTied,
      commentCount: row.commentCount,
    }));

  return {
    docType: 'summary',
    projectId: round.projectId,
    roundId: round.roundId,
    roundNumber: round.roundNumber,
    roundName: round.name,
    votingMethod: round.votingMethod,
    maxSelections: round.maxSelections,
    publishMode,
    summary: { ...analytics.summary },
    sumOfSupportPercentages: analytics.sumOfSupportPercentages,
    maxSupportCount: analytics.maxSupportCount,
    maxTotalPoints: analytics.maxTotalPoints,
    maxFavoriteCount: analytics.maxFavoriteCount,
    options,
    approval: approval ? { ...approval } : null,
    publishedByUid,
  };
}

export function buildPublishedDetailedSnapshot(params: {
  analytics: RoundAnalyticsResult;
  publishedByUid: string;
}): Omit<PublishedResultsDetailedRecord, 'publishedAtMs' | 'updatedAtMs'> {
  const { analytics, publishedByUid } = params;
  const { round, optionsByFixedOrder } = analytics;

  const matrixRows: PublishedMatrixRow[] = analytics.matrixRows
    .slice(0, 200)
    .map((row) => {
      const selectedOptionIds: string[] = [];
      let favoriteOptionId = '';
      const top3Rankings: [string, string, string] = ['', '', ''];
      const logoComments: Record<string, string> = {};

      for (const { option } of optionsByFixedOrder) {
        const cell = row.cellsByOptionId[option.optionId];
        if (!cell) continue;
        if (cell.comment) {
          logoComments[option.optionId] = cell.comment;
        }
        if (row.participationState === 'voted') {
          if (round.votingMethod === 'top_3_ranking') {
            if (cell.top3Rank === 1) top3Rankings[0] = option.optionId;
            if (cell.top3Rank === 2) top3Rankings[1] = option.optionId;
            if (cell.top3Rank === 3) top3Rankings[2] = option.optionId;
          } else {
            if (cell.selected) selectedOptionIds.push(option.optionId);
            if (cell.isFavorite) favoriteOptionId = option.optionId;
          }
        }
      }

      return {
        memberId: row.memberId,
        displayName: row.displayName,
        isHiddenMember: row.isHiddenMember,
        participationState: row.participationState,
        selectedOptionIds,
        favoriteOptionId,
        top3Rankings,
        logoComments,
        generalComment: row.generalComment,
        totalCommentCount: row.totalCommentCount,
        updatedAtMs: row.updatedAtMs,
      };
    });

  const logoFeedback: PublishedLogoFeedback[] = analytics.allLogoFeedback
    .slice(0, 500)
    .map((item) => ({ ...item }));

  const generalFeedback: PublishedGeneralFeedback[] = analytics.generalFeedback
    .slice(0, 200)
    .map((item) => ({ ...item }));

  return {
    docType: 'detailed',
    projectId: round.projectId,
    roundId: round.roundId,
    publishMode: 'detailed',
    matrixRows,
    logoFeedback,
    generalFeedback,
    publishedByUid,
  };
}

/**
 * Reconstructs a RoundAnalyticsResult strictly from publishedResults documents
 * for the Member Results page (so members NEVER touch raw ballots).
 * In 'summary' mode, detailed is null -> matrixRows and feedback arrays are empty.
 */
export function buildAnalyticsViewFromPublished(params: {
  round: VotingRoundRecord;
  summaryDoc: PublishedResultsSummaryRecord;
  detailedDoc: PublishedResultsDetailedRecord | null;
}): RoundAnalyticsResult {
  const { round, summaryDoc, detailedDoc } = params;
  const votingMethod = summaryDoc.votingMethod;

  const optionsByFixedOrder: OptionAnalyticsRow[] = summaryDoc.options.map(
    (stat) => {
      const optionRecord: LogoOptionRecord = {
        optionId: stat.optionId,
        projectId: summaryDoc.projectId,
        roundId: summaryDoc.roundId,
        code: stat.code,
        conceptName: stat.conceptName,
        description: '',
        coverImageUrl: stat.coverImageUrl,
        coverPublicId: '',
        images: stat.coverImageUrl
          ? [
              {
                id: `cover_${stat.optionId}`,
                secureUrl: stat.coverImageUrl,
                publicId: '',
                version: 0,
                width: 0,
                height: 0,
                bytes: 0,
                format: 'png',
                caption: '',
                isCover: true,
                sortOrder: 0,
              },
            ]
          : [],
        imageCount: stat.coverImageUrl ? 1 : 0,
        imageKeys: [],
        lastImageAddedAtMs: null,
        sortOrder: stat.sortOrder,
        active: stat.active,
        clonedFromOptionId: '',
        createdByUid: '',
        createdAtMs: null,
        updatedAtMs: null,
      };

      return {
        option: optionRecord,
        supportCount: stat.supportCount,
        supportPercent: stat.supportPercent,
        primaryRank: stat.primaryRank,
        isPrimaryTied: stat.isPrimaryTied,
        rank1Count: stat.rank1Count,
        rank2Count: stat.rank2Count,
        rank3Count: stat.rank3Count,
        totalPoints: stat.totalPoints,
        favoriteCount: stat.favoriteCount,
        explicitFavoriteCount: stat.favoriteCount,
        inferredFavoriteCount: 0,
        favoritePercent: stat.favoritePercent,
        favoriteRank: stat.favoriteRank,
        isFavoriteTied: stat.isFavoriteTied,
        commentCount: stat.commentCount,
      };
    }
  );

  const fixedIndexMap = new Map<string, number>(
    optionsByFixedOrder.map((row, idx) => [row.option.optionId, idx])
  );

  const optionsByPrimaryRank = [...optionsByFixedOrder].sort((a, b) => {
    const scoreA =
      votingMethod === 'top_3_ranking' ? a.totalPoints : a.supportCount;
    const scoreB =
      votingMethod === 'top_3_ranking' ? b.totalPoints : b.supportCount;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (
      (fixedIndexMap.get(a.option.optionId) ?? 0) -
      (fixedIndexMap.get(b.option.optionId) ?? 0)
    );
  });

  const optionsByFavoriteRank = [...optionsByFixedOrder].sort((a, b) => {
    if (b.favoriteCount !== a.favoriteCount) {
      return b.favoriteCount - a.favoriteCount;
    }
    if (b.supportCount !== a.supportCount) {
      return b.supportCount - a.supportCount;
    }
    return (
      (fixedIndexMap.get(a.option.optionId) ?? 0) -
      (fixedIndexMap.get(b.option.optionId) ?? 0)
    );
  });

  // Only populate matrix & feedback when detailedDoc is explicitly provided (detailed mode)
  const matrixRows: MatrixMemberRow[] = detailedDoc
    ? detailedDoc.matrixRows.map((row) => {
        const cellsByOptionId: Record<string, MatrixCell> = {};
        let logoCommentCount = 0;

        for (const { option } of optionsByFixedOrder) {
          const comment = row.logoComments?.[option.optionId] ?? '';
          if (comment) logoCommentCount += 1;

          let selected = false;
          let isFavorite = false;
          let top3Rank: 1 | 2 | 3 | null = null;
          let top3Points = 0;

          if (row.participationState === 'voted') {
            if (votingMethod === 'top_3_ranking') {
              if (row.top3Rankings[0] === option.optionId) {
                selected = true;
                top3Rank = 1;
                top3Points = 3;
              } else if (row.top3Rankings[1] === option.optionId) {
                selected = true;
                top3Rank = 2;
                top3Points = 2;
              } else if (row.top3Rankings[2] === option.optionId) {
                selected = true;
                top3Rank = 3;
                top3Points = 1;
              }
            } else {
              selected = row.selectedOptionIds.includes(option.optionId);
              isFavorite =
                votingMethod === 'multiple_with_favorite' &&
                selected &&
                row.favoriteOptionId === option.optionId;
            }
          }

          cellsByOptionId[option.optionId] = {
            optionId: option.optionId,
            selected,
            isFavorite,
            favoriteSource: isFavorite ? 'explicit' : 'none',
            top3Rank,
            top3Points,
            comment,
          };
        }

        return {
          memberId: row.memberId,
          displayName: row.displayName,
          isHiddenMember: row.isHiddenMember,
          participationState: row.participationState,
          ballotVotingMethod: null,
          cellsByOptionId,
          generalComment: row.generalComment,
          logoCommentCount,
          totalCommentCount: row.totalCommentCount,
          submittedAtMs: row.updatedAtMs,
          updatedAtMs: row.updatedAtMs,
        };
      })
    : [];

  const allLogoFeedback = detailedDoc ? detailedDoc.logoFeedback : [];
  const generalFeedback = detailedDoc ? detailedDoc.generalFeedback : [];

  const feedbackByLogo = detailedDoc
    ? optionsByFixedOrder
        .map(({ option }) => ({
          option,
          items: allLogoFeedback.filter(
            (item) => item.optionId === option.optionId
          ),
        }))
        .filter((group) => group.items.length > 0)
    : [];

  const feedbackByMember: MemberFeedbackGroup[] = [];
  if (detailedDoc) {
    for (const row of detailedDoc.matrixRows) {
      const memberLogoComments = allLogoFeedback
        .filter((item) => item.memberId === row.memberId)
        .map((item) => ({
          optionId: item.optionId,
          optionCode: item.optionCode,
          optionConceptName: item.optionConceptName,
          selectionContext: item.selectionContext,
          comment: item.comment,
        }));
      const totalComments =
        memberLogoComments.length + (row.generalComment.trim() ? 1 : 0);
      if (totalComments > 0) {
        feedbackByMember.push({
          memberId: row.memberId,
          memberName: row.displayName,
          participationState: row.participationState,
          isHiddenMember: row.isHiddenMember,
          generalComment: row.generalComment,
          logoComments: memberLogoComments,
          totalComments,
          updatedAtMs: row.updatedAtMs,
        });
      }
    }
  }

  return {
    round: {
      ...round,
      publishMode: summaryDoc.publishMode,
      approval: summaryDoc.approval,
    },
    votingMethod,
    summary: summaryDoc.summary,
    optionsByFixedOrder,
    optionsByPrimaryRank,
    optionsByFavoriteRank,
    sumOfSupportPercentages: summaryDoc.sumOfSupportPercentages,
    maxSupportCount: summaryDoc.maxSupportCount,
    maxTotalPoints: summaryDoc.maxTotalPoints,
    maxFavoriteCount: summaryDoc.maxFavoriteCount,
    mixedMethodStats: {
      legacySingleChoiceBallotCount: 0,
      inferredFavoriteBallotCount: 0,
      explicitFavoriteBallotCount: 0,
    },
    matrixRows,
    feedbackByLogo,
    allLogoFeedback,
    generalFeedback,
    feedbackByMember,
  };
}
