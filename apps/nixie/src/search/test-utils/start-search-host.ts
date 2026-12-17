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
}

// The kernel's default, set here so the host and search share one stop budget.
const STOP_TIMEOUT_MS = 5000;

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

  const clock = buildQuickClock();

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
    { mode, stopTimeoutMs: STOP_TIMEOUT_MS },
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
      const pending = await closeNixieSearch(search, { clock, timeoutMs: STOP_TIMEOUT_MS });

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

// Worker passes run every few seconds in production; a test process waits a few milliseconds
// between them, so a kill lands between passes as it would in a running host. A wait as long as
// the host's stop timeout runs in real time, so a stop gives a pass its real time to end.
const PASS_GAP_MS = 10;

function buildQuickClock(): Clock {
  return {
    now: () => Date.now(),
    sleep: (durationMs, signal) =>
      new Promise((resolve) => {
        const waitMs = durationMs >= STOP_TIMEOUT_MS ? durationMs : PASS_GAP_MS;
        const timer = setTimeout(resolve, waitMs);

        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          resolve();
        });
      }),
  };
}
