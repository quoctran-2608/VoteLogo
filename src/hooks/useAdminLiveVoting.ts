import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ADMIN_MEMBERS_QUERY_LIMIT,
  fetchRoundAnalyticsSnapshotForAdmin,
  subscribeRoundLiveAnalyticsForAdmin,
} from '../services/firestoreService';
import type {
  BallotRecord,
  LogoOptionRecord,
  MemberRecord,
  ProjectRecord,
  VotingRoundRecord,
} from '../types';
import {
  computeSessionBallotDiff,
  mergeOptionSessionActivity,
  type LiveRoundFeedSource,
  type OptionSessionActivity,
  type SessionBallotChangeEvent,
} from '../utils/liveVotingFeed';
import {
  computeRoundAnalytics,
  type RoundAnalyticsResult,
} from '../utils/resultsAnalytics';

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'snapshot'
  | 'offline_cached'
  | 'error';

export interface LiveRoundTarget {
  project: ProjectRecord;
  roundId: string;
  /** 'live' uses 3 Firestore onSnapshot listeners; 'snapshot' uses one-time getDocs (0 listeners). */
  mode: 'live' | 'snapshot';
}

interface RawRoundEntry {
  key: string;
  projectId: string;
  roundId: string;
  mode: 'live' | 'snapshot';
  round: VotingRoundRecord | null;
  options: LogoOptionRecord[];
  ballots: BallotRecord[];
  fromCache: boolean;
  syncedAtMs: number;
  truncationWarnings: string[];
}

export interface AdminLiveVotingState {
  connectionState: LiveConnectionState;
  loadingInitial: boolean;
  refreshing: boolean;
  error: string | null;
  lastSyncedAtMs: number | null;
  activeListenerCount: number;
  truncationWarnings: string[];
  sources: LiveRoundFeedSource[];
  analyticsByKey: Record<string, RoundAnalyticsResult>;
  optionSessionActivityByRoundKey: Record<
    string,
    Record<string, OptionSessionActivity>
  >;
  highlightedBallotKeys: Set<string>;
  sessionNewOrUpdatedCount: number;
  refreshNow: () => Promise<void>;
  retryConnection: () => void;
}

const HIGHLIGHT_DURATION_MS = 8500;

export function makeRoundScopeKey(projectId: string, roundId: string): string {
  return `${projectId}__${roundId}`;
}

/**
 * Shared real-time / on-demand voting analytics hook for Admin pages:
 * - AdminOverviewPage (all open rounds OR single selected project/round)
 * - AdminResultsFeedbackPage (live when open, one-shot snapshot when closed/draft/gallery/cancelled)
 *
 * Guarantees:
 * - Reuses shared `members` from AdminWorkspace (zero redundant members reads).
 * - Opens 3 listeners per 'live' target and 0 listeners per 'snapshot' target.
 * - Cleanly unsubscribes all listeners on unmount or scope change.
 * - Guards against stale async responses via monotonic epoch ref.
 * - Never marks initial snapshot ballots as new.
 * - Preserves last good data during transient network errors.
 */
export function useAdminLiveVoting(params: {
  targets: LiveRoundTarget[];
  members: MemberRecord[];
  enabled?: boolean;
}): AdminLiveVotingState {
  const { targets, members, enabled = true } = params;

  const [entriesByKey, setEntriesByKey] = useState<
    Record<string, RawRoundEntry>
  >({});
  const [sessionEventsByRoundKey, setSessionEventsByRoundKey] = useState<
    Record<string, Map<string, SessionBallotChangeEvent>>
  >({});
  const [optionActivityByRoundKey, setOptionActivityByRoundKey] = useState<
    Record<string, Record<string, OptionSessionActivity>>
  >({});
  const [highlightedBallotKeys, setHighlightedBallotKeys] = useState<
    Set<string>
  >(() => new Set());
  const [sessionNewOrUpdatedCount, setSessionNewOrUpdatedCount] = useState(0);

  const [loadingInitial, setLoadingInitial] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBrowserOffline, setIsBrowserOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [retryNonce, setRetryNonce] = useState(0);

  const epochRef = useRef(0);
  const baselineBallotsRef = useRef<Map<string, Map<string, BallotRecord>>>(
    new Map()
  );
  const highlightTimersRef = useRef<Map<string, number>>(new Map());
  const membersRef = useRef(members);
  membersRef.current = members;

  const targetSignature = useMemo(() => {
    if (!enabled || targets.length === 0) return '';
    return targets
      .map((t) => `${t.project.projectId}:${t.roundId}:${t.mode}`)
      .sort()
      .join('|');
  }, [enabled, targets]);

  const targetsByKey = useMemo(() => {
    const map = new Map<string, LiveRoundTarget>();
    for (const t of targets) {
      map.set(makeRoundScopeKey(t.project.projectId, t.roundId), t);
    }
    return map;
  }, [targets]);

  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  // Monitor browser online/offline transitions cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsBrowserOffline(false);
    const handleOffline = () => setIsBrowserOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const clearHighlightTimers = useCallback(() => {
    for (const timerId of highlightTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    highlightTimersRef.current.clear();
  }, []);

  const scheduleBallotHighlights = useCallback(
    (keys: string[]) => {
      if (keys.length === 0) return;
      setHighlightedBallotKeys((prev) => {
        const next = new Set(prev);
        for (const k of keys) next.add(k);
        return next;
      });

      for (const k of keys) {
        const existingTimer = highlightTimersRef.current.get(k);
        if (existingTimer !== undefined) {
          window.clearTimeout(existingTimer);
        }
        const timerId = window.setTimeout(() => {
          highlightTimersRef.current.delete(k);
          setHighlightedBallotKeys((prev) => {
            if (!prev.has(k)) return prev;
            const next = new Set(prev);
            next.delete(k);
            return next;
          });
        }, HIGHLIGHT_DURATION_MS);
        highlightTimersRef.current.set(k, timerId);
      }
    },
    []
  );

  // Core subscription + snapshot lifecycle tied strictly to targetSignature & retryNonce
  useEffect(() => {
    epochRef.current += 1;
    const currentEpoch = epochRef.current;

    clearHighlightTimers();
    baselineBallotsRef.current.clear();
    setEntriesByKey({});
    setSessionEventsByRoundKey({});
    setOptionActivityByRoundKey({});
    setHighlightedBallotKeys(new Set());
    setSessionNewOrUpdatedCount(0);
    setError(null);

    const activeTargets = targetsRef.current;
    if (!enabled || activeTargets.length === 0) {
      setLoadingInitial(false);
      return;
    }

    setLoadingInitial(true);
    const readyKeys = new Set<string>();
    const unsubscribes: Array<() => void> = [];

    const markTargetReady = (key: string) => {
      readyKeys.add(key);
      if (readyKeys.size >= activeTargets.length) {
        setLoadingInitial(false);
      }
    };

    const handleTargetPayload = (
      key: string,
      entry: RawRoundEntry,
      allowLiveDiff: boolean
    ) => {
      if (epochRef.current !== currentEpoch) return;

      const nextBallotMap = new Map<string, BallotRecord>();
      for (const b of entry.ballots) {
        if (b.memberId) nextBallotMap.set(b.memberId, b);
      }

      const prevBallotMap = baselineBallotsRef.current.get(key);
      if (!prevBallotMap) {
        // Initial load: establish baseline ONLY — never mark existing ballots as new
        baselineBallotsRef.current.set(key, nextBallotMap);
      } else if (allowLiveDiff && entry.round) {
        const diff = computeSessionBallotDiff({
          prevBallotsByMember: prevBallotMap,
          nextBallots: entry.ballots,
          roundVotingMethod: entry.round.votingMethod,
          nowMs: entry.syncedAtMs,
        });
        baselineBallotsRef.current.set(key, nextBallotMap);

        if (diff.events.length > 0) {
          const memberNamesById = new Map<string, string>();
          for (const m of membersRef.current) {
            memberNamesById.set(m.memberId, m.displayName);
          }
          for (const b of entry.ballots) {
            if (b.memberId && b.memberName && !memberNamesById.has(b.memberId)) {
              memberNamesById.set(b.memberId, b.memberName);
            }
          }

          setSessionEventsByRoundKey((prev) => {
            const nextMap = new Map(prev[key] ?? []);
            for (const ev of diff.events) {
              nextMap.set(ev.memberId, ev);
            }
            return { ...prev, [key]: nextMap };
          });

          setOptionActivityByRoundKey((prev) => ({
            ...prev,
            [key]: mergeOptionSessionActivity(
              prev[key] ?? {},
              diff,
              memberNamesById
            ),
          }));

          setSessionNewOrUpdatedCount((prev) => prev + diff.events.length);

          const highlightKeys = diff.changedMemberIds.map(
            (memberId) => `${entry.projectId}__${entry.roundId}__${memberId}`
          );
          scheduleBallotHighlights(highlightKeys);
        }
      } else {
        baselineBallotsRef.current.set(key, nextBallotMap);
      }

      setEntriesByKey((prev) => ({
        ...prev,
        [key]: entry,
      }));
      setError(null);
      markTargetReady(key);
    };

    for (const target of activeTargets) {
      const key = makeRoundScopeKey(target.project.projectId, target.roundId);

      if (target.mode === 'live') {
        const unsub = subscribeRoundLiveAnalyticsForAdmin(
          target.project.projectId,
          target.roundId,
          {
            onData: (payload) => {
              handleTargetPayload(
                key,
                {
                  key,
                  projectId: payload.projectId,
                  roundId: payload.roundId,
                  mode: 'live',
                  round: payload.round,
                  options: payload.options,
                  ballots: payload.ballots,
                  fromCache: payload.fromCache,
                  syncedAtMs: payload.receivedAtMs,
                  truncationWarnings: payload.truncationWarnings,
                },
                true
              );
            },
            onError: (err) => {
              if (epochRef.current !== currentEpoch) return;
              // Preserve existing displayed data; surface recoverable error state
              setError(
                err.message ||
                  'Mất kết nối đồng bộ trực tiếp. Số liệu gần nhất vẫn đang được giữ lại.'
              );
              setLoadingInitial(false);
            },
          },
          membersRef.current.length
        );
        unsubscribes.push(unsub);
      } else {
        // Closed / draft / gallery / cancelled round: one-shot fetch (0 live listeners)
        fetchRoundAnalyticsSnapshotForAdmin(
          target.project.projectId,
          target.roundId,
          membersRef.current
        )
          .then((snap) => {
            if (epochRef.current !== currentEpoch) return;
            handleTargetPayload(
              key,
              {
                key,
                projectId: target.project.projectId,
                roundId: target.roundId,
                mode: 'snapshot',
                round: snap.round,
                options: snap.options,
                ballots: snap.ballots,
                fromCache: false,
                syncedAtMs: snap.fetchedAtMs,
                truncationWarnings: snap.truncationWarnings ?? [],
              },
              false
            );
          })
          .catch((err) => {
            if (epochRef.current !== currentEpoch) return;
            setError(
              err instanceof Error
                ? err.message
                : 'Không thể tải dữ liệu vòng bình chọn.'
            );
            setLoadingInitial(false);
          });
      }
    }

    return () => {
      for (const unsub of unsubscribes) {
        unsub();
      }
      clearHighlightTimers();
    };
  }, [
    targetSignature,
    enabled,
    retryNonce,
    clearHighlightTimers,
    scheduleBallotHighlights,
  ]);

  // Manual refresh fallback (keeps existing data visible during refresh)
  const refreshNow = useCallback(async () => {
    const activeTargets = targetsRef.current;
    if (!enabled || activeTargets.length === 0) return;

    const capturedEpoch = epochRef.current;
    setRefreshing(true);
    setError(null);

    try {
      const results = await Promise.all(
        activeTargets.map(async (target) => {
          const snap = await fetchRoundAnalyticsSnapshotForAdmin(
            target.project.projectId,
            target.roundId,
            membersRef.current
          );
          return { target, snap };
        })
      );

      if (epochRef.current !== capturedEpoch) return;

      setEntriesByKey((prev) => {
        const next = { ...prev };
        for (const { target, snap } of results) {
          const key = makeRoundScopeKey(
            target.project.projectId,
            target.roundId
          );
          const nextBallotMap = new Map<string, BallotRecord>();
          for (const b of snap.ballots) {
            if (b.memberId) nextBallotMap.set(b.memberId, b);
          }
          baselineBallotsRef.current.set(key, nextBallotMap);
          next[key] = {
            key,
            projectId: target.project.projectId,
            roundId: target.roundId,
            mode: target.mode,
            round: snap.round,
            options: snap.options,
            ballots: snap.ballots,
            fromCache: false,
            syncedAtMs: snap.fetchedAtMs,
            truncationWarnings: snap.truncationWarnings ?? [],
          };
        }
        return next;
      });
    } catch (err) {
      if (epochRef.current !== capturedEpoch) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể tải lại số liệu lúc này. Số liệu gần nhất vẫn được giữ lại.'
      );
    } finally {
      if (epochRef.current === capturedEpoch) {
        setRefreshing(false);
      }
    }
  }, [enabled]);

  const retryConnection = useCallback(() => {
    setError(null);
    setRetryNonce((n) => n + 1);
  }, []);

  // Recompute pure RoundAnalyticsResult whenever entries or members change
  const { sources, analyticsByKey, truncationWarnings, lastSyncedAtMs, anyFromCache } =
    useMemo(() => {
      const nextSources: LiveRoundFeedSource[] = [];
      const nextAnalyticsByKey: Record<string, RoundAnalyticsResult> = {};
      const warningsSet = new Set<string>();
      let latestSync: number | null = null;
      let fromCacheFlag = false;

      if (members.length >= ADMIN_MEMBERS_QUERY_LIMIT) {
        warningsSet.add(
          `Danh sách thành viên đã chạm giới hạn truy vấn (${ADMIN_MEMBERS_QUERY_LIMIT} thành viên).`
        );
      }

      for (const target of targets) {
        const key = makeRoundScopeKey(target.project.projectId, target.roundId);
        const entry = entriesByKey[key];
        if (!entry || !entry.round) continue;

        if (entry.fromCache) fromCacheFlag = true;
        if (latestSync === null || entry.syncedAtMs > latestSync) {
          latestSync = entry.syncedAtMs;
        }
        for (const w of entry.truncationWarnings) {
          warningsSet.add(w);
        }

        const analytics = computeRoundAnalytics({
          round: entry.round,
          options: entry.options,
          ballots: entry.ballots,
          members,
        });

        nextAnalyticsByKey[key] = analytics;
        nextSources.push({
          project: targetsByKey.get(key)?.project ?? target.project,
          analytics,
          sessionEventsByMember: sessionEventsByRoundKey[key],
        });
      }

      return {
        sources: nextSources,
        analyticsByKey: nextAnalyticsByKey,
        truncationWarnings: Array.from(warningsSet),
        lastSyncedAtMs: latestSync,
        anyFromCache: fromCacheFlag,
      };
    }, [entriesByKey, members, targets, targetsByKey, sessionEventsByRoundKey]);

  const liveTargetCount = useMemo(
    () => (enabled ? targets.filter((t) => t.mode === 'live').length : 0),
    [enabled, targets]
  );

  const activeListenerCount = liveTargetCount * 3;

  const connectionState: LiveConnectionState = useMemo(() => {
    if (!enabled || targets.length === 0) return 'idle';
    if (error) return 'error';
    if (isBrowserOffline) return 'offline_cached';
    if (loadingInitial) return 'connecting';
    if (liveTargetCount > 0) {
      return anyFromCache ? 'offline_cached' : 'live';
    }
    return 'snapshot';
  }, [
    enabled,
    targets.length,
    error,
    isBrowserOffline,
    loadingInitial,
    liveTargetCount,
    anyFromCache,
  ]);

  return {
    connectionState,
    loadingInitial,
    refreshing,
    error,
    lastSyncedAtMs,
    activeListenerCount,
    truncationWarnings,
    sources,
    analyticsByKey,
    optionSessionActivityByRoundKey: optionActivityByRoundKey,
    highlightedBallotKeys,
    sessionNewOrUpdatedCount,
    refreshNow,
    retryConnection,
  };
}
