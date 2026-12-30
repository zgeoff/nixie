import type { ActionID, WorkerContext } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { MINUTE_MS, PUBLISHED_KIND, SCREEN_KINDS } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import type { ScreensParts, ScreensScope } from '../types.ts';
import { RETRY_MS } from './constants.ts';
import { pickPauseMs } from './pick-pause-ms.ts';
import { readSourceTargets } from './read-source-targets.ts';
import { runSource } from './run-source.ts';
import type { SourceRun } from './run-source.ts';
import type { PageSourceTarget } from './types.ts';

interface Schedules {
  // When each source is due next, or null for one that is done.
  readonly dueAtMs: Map<string, number | null>;

  // Until when each site is left alone.
  readonly pausedUntilMs: Map<string, number>;

  // The sources that this round's network was opened for.
  round: readonly PageSourceTarget[];
}

// Fetches what the pages on the open screens declared. Each source has a time of its own, and one that
// fails or is refused stops no other. All of it is in memory, so a restart fetches each again.
export function buildPageDataWorker(kit: ScreensKit, parts: ScreensParts) {
  const schedules: Schedules = { dueAtMs: new Map(), pausedUntilMs: new Map(), round: [] };

  return kit.worker({
    name: 'page-data',
    everyMs: MINUTE_MS,

    // A tide table stays right while you pause nixie.
    runsWhileHeld: 'only-a-pause',
    wakesOn: {
      kinds: [
        SCREEN_KINDS.placed,
        SCREEN_KINDS.layoutRestored,
        SCREEN_KINDS.switched,
        SCREEN_KINDS.connected,
        PUBLISHED_KIND,
      ],
    },
    reaches: async (tx) => {
      const targets = await readSourceTargets(tx, parts);

      dropGone(parts, schedules, targets);

      const due = targets.filter((target) => isDue(schedules, target, tx.nowMs));

      schedules.round = pickRound(sortByWait(schedules, due));

      return schedules.round.map((target) => ({
        origin: new URL(target.url).origin,
        ...(target.within === undefined ? {} : { within: target.within }),
        coveredBy: toTagged<ActionID>(target.coveredBy),
      }));
    },
    work: async (context) => {
      const bySite = Map.groupBy(schedules.round, (target) => new URL(target.url).origin);

      await Promise.all(
        [...bySite.values()].map((targets) => runSite(context, parts, schedules, targets)),
      );

      const targets = await context.read((tx) => readSourceTargets(tx, parts));

      const times = targets
        .filter((target) => target.isActive)
        .flatMap((target) => pickDueAtMs(schedules, target) ?? []);

      return { nextAtMs: times.length === 0 ? null : Math.min(...times) };
    },
  });
}

// Drops the times and the bodies of what no screen shows any more.
function dropGone(
  parts: Pick<ScreensParts, 'data'>,
  schedules: Schedules,
  targets: readonly PageSourceTarget[],
): void {
  const keys = new Set(targets.map((target) => buildKey(target)));

  for (const key of schedules.dueAtMs.keys()) {
    if (!keys.has(key)) {
      schedules.dueAtMs.delete(key);
    }
  }

  parts.data.keepOnly(targets.map((target) => target.shownID));
}

// Another place or publish makes another key, so a source that was refused is tried again after it.
function buildKey(target: PageSourceTarget): string {
  return JSON.stringify([target.shownID, target.url, target.coveredBy]);
}

function isDue(schedules: Schedules, target: PageSourceTarget, nowMs: number): boolean {
  const dueAtMs = pickDueAtMs(schedules, target);

  return target.isActive && dueAtMs !== null && dueAtMs <= nowMs;
}

// When the source is due, a pause of its site counted in, or null for never again.
function pickDueAtMs(schedules: Schedules, target: PageSourceTarget): number | null {
  const dueAtMs = schedules.dueAtMs.get(buildKey(target));
  const pausedUntilMs = schedules.pausedUntilMs.get(new URL(target.url).origin) ?? 0;

  return dueAtMs === null ? null : Math.max(dueAtMs ?? 0, pausedUntilMs);
}

function pickRound(due: readonly PageSourceTarget[]): readonly PageSourceTarget[] {
  const firstBySite = new Map<string, PageSourceTarget>();

  return due.filter((target) => {
    const site = new URL(target.url).origin;

    const first = firstBySite.get(site);

    if (first === undefined) {
      firstBySite.set(site, target);

      return true;
    }

    // Each fetch uses the round's network pass, which allows all the ranges it opens for this origin.
    return first.coveredBy === target.coveredBy && first.within === target.within;
  });
}

// The one that waited longest first, so one that keeps failing never holds back the rest of its site.
function sortByWait(
  schedules: Schedules,
  due: readonly PageSourceTarget[],
): readonly PageSourceTarget[] {
  const readDueAtMs = (target: PageSourceTarget) => schedules.dueAtMs.get(buildKey(target)) ?? 0;

  return due.toSorted((one, other) => readDueAtMs(one) - readDueAtMs(other));
}

async function runSite(
  context: WorkerContext<ScreensScope>,
  parts: ScreensParts,
  schedules: Schedules,
  targets: readonly PageSourceTarget[],
): Promise<void> {
  for (const target of targets) {
    const now = await context.read(async (tx) => ({
      nowMs: tx.nowMs,
      targets: await readSourceTargets(tx, parts),
    }));

    // The page may have gone, or its site asked for a pause, while an earlier one was fetched.
    const isWanted = now.targets.some((other) => buildKey(other) === buildKey(target));

    if (context.closing.aborted || !isWanted || !isDue(schedules, target, now.nowMs)) {
      continue;
    }

    const run = await runSource(context, parts.options, target.url);
    const doneAtMs = await context.read((tx) => Promise.resolve(tx.nowMs));

    writeRun(parts, schedules, { target, run, nowMs: doneAtMs });
  }
}

interface FinishedRun {
  readonly target: PageSourceTarget;
  readonly run: SourceRun;
  readonly nowMs: number;
}

// Keeps what came back for the page, and tells the page and its errors.
function writeRun(parts: ScreensParts, schedules: Schedules, finished: FinishedRun): void {
  const target = finished.target;
  const nowMs = finished.nowMs;

  const site = new URL(target.url).origin;

  if (finished.run.kind === 'cut') {
    return;
  }

  const refreshAtMs =
    target.refreshMinutes === null ? null : nowMs + target.refreshMinutes * MINUTE_MS;

  // The rest of an address may be private, so an error names the site alone.
  const writeError = (code: 'REFUSED' | 'FAILED', reason: string): void => {
    parts.data.write(target.shownID, target.url, { kind: 'refused', code });
    parts.live.addError(target, { atMs: nowMs, message: `${site}: ${reason}` });
  };

  const dueAtMs = match(finished.run)
    .with({ kind: 'whole' }, (run) => {
      const pauseMs = pickPauseMs(run.status, run.retryAfter, nowMs);

      if (pauseMs !== null) {
        schedules.pausedUntilMs.set(site, nowMs + pauseMs);
      }

      parts.data.write(target.shownID, target.url, {
        kind: 'whole',
        status: run.status,
        type: run.type,
        body: run.body,
        fetchedAtMs: nowMs,
      });

      // A source that is read once has not been read until its site gives an answer of its own.
      return pauseMs === null && run.status < 500
        ? refreshAtMs
        : (refreshAtMs ?? nowMs + (pauseMs ?? RETRY_MS));
    })
    .with({ kind: 'failed' }, (run) => {
      writeError('FAILED', run.reason);

      return refreshAtMs ?? nowMs + RETRY_MS;
    })
    .with({ kind: 'refused' }, (run) => {
      writeError('REFUSED', run.reason);

      return null;
    })
    .exhaustive();

  schedules.dueAtMs.set(buildKey(target), dueAtMs);

  for (const tab of parts.live.listTabs(target.screenID)) {
    tab.send({ kind: 'source-changed', shownID: target.shownID, url: target.url });
  }
}
