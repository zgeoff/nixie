import { existsSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { SubjectRef } from '@heynixie/kernel';
import { startInstalledHost } from '@heynixie/kernel/test-utils';
import type { Encoder, SearchResult } from '@heynixie/search';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixieSearch } from '../../start/build-nixie-search.ts';
import { buildQuickClock } from './build-quick-clock.ts';
import { buildSearchNotebook } from './build-search-notebook.ts';

export interface SearchHostPlan {
  readonly dataPath: string;
  readonly encoder: Encoder | null;

  // how long a stop waits for the host, search included; the kernel's default when left out
  readonly stopTimeoutMs?: number;
}

const DEFAULT_STOP_TIMEOUT_MS = 5000;

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 11);

// The kernel, a notebook that opts in to search, and the distribution's search, started on a SQLite
// file as a distribution starts it, with its workers running.
export async function startSearchHost(plan: SearchHostPlan) {
  const isNew = !existsSync(plan.dataPath);

  const opened = await openSqliteStore(plan.dataPath, {
    log: throwHookFailure,
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const notebook = buildSearchNotebook('notes');
  const quick = buildQuickClock();
  const logged: Readonly<Record<string, unknown>>[] = [];

  const started = await startInstalledHost(opened.store, {
    isNew,
    keyRing: openLocalKeyRing(ROOT_KEY),
    clock: quick.clock,
    ids: {
      uuid: () => crypto.randomUUID(),
      bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
    },
    roles: { owner: 'Owner' },
    features: [notebook.feature],
    services: [buildNixieSearch(plan.encoder, null, throwHookFailure)],
    stopTimeoutMs: plan.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
    log: (event, fields) => {
      logged.push({ event, ...fields });
    },
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const ownerActor = started.host.actors.get('owner');

  invariant(ownerActor !== undefined, 'the host has no owner actor');

  const owner = started.host.capability(ownerActor, ['notes.write', 'notes.forget']);

  return {
    host: started.host,
    logged,

    // The host's stop stops search too, within the stop timeout, in real time.
    stop: () => {
      quick.startRealTime();

      return started.host.stop({ graceMs: 0 });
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
      const query = await notebook.notes.encodeQuery(text);

      return notebook.notes.readHits({ text, query, limit: 5, minSimilarity: 0.5 });
    },
  };
}
