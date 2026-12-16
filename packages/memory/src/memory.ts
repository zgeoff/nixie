import { DEFAULT_PINNED_CORE_TOKENS } from './constants.ts';
import { buildChangeState } from './operations/build-change-state.ts';
import { buildContext } from './operations/build-context.ts';
import { buildEdit } from './operations/build-edit.ts';
import { buildForget } from './operations/build-forget.ts';
import { buildPin } from './operations/build-pin.ts';
import { buildRecall } from './operations/build-recall.ts';
import { buildRemember } from './operations/build-remember.ts';
import { createMemorySearch } from './search/create-memory-search.ts';
import { memoryProjection } from './state/memory-projection.ts';
import { MEMORY_SCHEMA } from './state/memory-schema.ts';
import type { Memory, MemoryOptions } from './types.ts';
import { buildEncodeWorker } from './workers/build-encode-worker.ts';
import { buildLapseWorker } from './workers/build-lapse-worker.ts';

// Durable items with a version for each edit, cited sources, an end time, pinning, retirement and
// forgetting, and search by keywords and meaning. Text, labels and vectors never reach a table:
// text stays in sealed events, and the search indexes live in process memory only.
export function memory(options: MemoryOptions): Memory {
  const search = createMemorySearch(options);
  const budget = options.pinnedCoreTokens ?? DEFAULT_PINNED_CORE_TOKENS;

  return {
    name: 'memory',
    schema: MEMORY_SCHEMA,
    projections: [memoryProjection],
    operations: {
      'memory.remember': buildRemember(budget),
      'memory.edit': buildEdit(budget),
      'memory.retire': buildChangeState('retire', budget),
      'memory.restore': buildChangeState('restore', budget),
      'memory.pin': buildPin(budget),
      'memory.forget': buildForget(search),
      'memory.recall': buildRecall(search),
      'memory.context': buildContext(search),
    },
    workers: [
      buildLapseWorker(),
      ...(options.encoder === undefined ? [] : [buildEncodeWorker(search)]),
    ],
  };
}
