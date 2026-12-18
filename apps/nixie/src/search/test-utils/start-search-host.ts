import { existsSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import { allowAll, startHost } from '@heynixie/kernel';
import type { Clock, SubjectRef } from '@heynixie/kernel';
import type { Encoder, SearchFailure, SearchResult } from '@heynixie/search';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixieSearch } from '../build-nixie-search.ts';
import { closeNixieSearch } from '../close-nixie-search.ts';
import { buildNotebookOwner } from './build-notebook-owner.ts';
import { buildSearchNotebook } from './build-search-notebook.ts';

export interface SearchHostPlan {
  readonly dataPath: string;
  readonly encoder: Encoder | null;

  // how long a stop waits for the host, then for search; the kernel's default when left out
  readonly stopTimeoutMs?: number;
}

const DEFAULT_STOP_TIMEOUT_MS = 5000;

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 11);

// The kernel, a notebook that opts in to search, and the distribution's search, started on a SQLite
// file as a distribution starts it, with its workers running.
export async function startSearchHost(plan: SearchHostPlan) {
  const mode = existsSync(plan.dataPath) ? 'start' : 'install';
  const reported: SearchFailure[] = [];

  const opened = await openSqliteStore(plan.dataPath, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const search = buildNixieSearch({
    owners: [buildNotebookOwner('notes')],
    encoder: plan.encoder,
    report: (failure) => {
      reported.push(failure);
    },
  });

  const stopTimeoutMs = plan.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
  const clock = buildQuickClock(stopTimeoutMs);

  const started = await startHost(
    {
      store: opened.store,
      keyRing: openLocalKeyRing(ROOT_KEY),
      clock,
      ids: {
        uuid: () => crypto.randomUUID(),
        bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      },
      features: [buildSearchNotebook('notes', search.for('notes'))],
      policy: allowAll,
      policyTimeoutMs: 5000,
      actors: [{ role: 'owner', label: 'Owner' }],
      outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
      coreSubjects: [],
      bind: () => {},
    },
    { mode, stopTimeoutMs },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const ownerActor = started.host.actors.get('owner');

  invariant(ownerActor !== undefined, 'the host has no owner actor');

  const owner = started.host.capability(ownerActor, ['notes.write', 'notes.forget']);

  return {
    host: started.host,
    reported,

    // As the distribution stops: the host first, then search, each within the stop timeout.
    stop: async () => {
      const report = await started.host.stop();
      const pending = await closeNixieSearch(search, { clock, timeoutMs: stopTimeoutMs });

      return { ...report, abandoned: [...report.abandoned, ...pending] };
    },
    write: async (text: string): Promise<SubjectRef> => {
      const result = await owner.act('notes.write', { text });

      invariant(result.kind === 'done', 'the note was written');

      const noteID = z.object({ noteID: z.string() }).parse(result.value).noteID;

      return { type: 'notes.note', id: noteID };
    },
    forget: (note: SubjectRef) =>
      owner.act('notes.forget', { note: { type: 'notes.note', id: note.id } }),
    readNoteHits: async (text: string): Promise<SearchResult> => {
      const scope = search.for('notes');

      const query = await scope.encodeQuery(text);

      return scope.readHits({ text, query, limit: 5, minSimilarity: 0.5 });
    },
  };
}

// A worker does its work every few seconds in production; a test process waits a few milliseconds
// between rounds, so a kill lands between rounds as it would in a running host.
const WORK_GAP_MS = 10;

// Longer than any wait between two rounds of work of one worker that has work to do.
const REAL_WAIT_FROM_MS = 5000;

// Runs the stop timeout in real time, so a stop gives a worker's work its real time to end.
function buildQuickClock(stopTimeoutMs: number): Clock {
  return {
    now: () => Date.now(),
    sleep: (durationMs, signal) =>
      new Promise((resolve) => {
        // a worker whose work ends after the stop began sleeps on a signal that has aborted
        if (signal.aborted) {
          resolve();

          return;
        }

        const isReal = durationMs === stopTimeoutMs || durationMs >= REAL_WAIT_FROM_MS;
        const waitMs = isReal ? durationMs : WORK_GAP_MS;
        const timer = setTimeout(resolve, waitMs);

        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          resolve();
        });
      }),
  };
}
