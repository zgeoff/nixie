import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, SubjectRef } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import type { QueryVector } from '@heynixie/search';
import { DEFAULT_PINNED_CORE_TOKENS } from './constants.ts';
import { buildMemoryItems } from './items/build-memory-items.ts';
import { buildNotices } from './operations/notices/build-notices.ts';
import { buildUndo } from './operations/notices/build-undo.ts';
import { buildContext } from './operations/reads/build-context.ts';
import { buildRecall } from './operations/reads/build-recall.ts';
import { describeItem } from './operations/reads/describe-item.ts';
import { readMatchingItems } from './operations/reads/read-matching-items.ts';
import type { MemoryParts } from './operations/types.ts';
import { buildChangeState } from './operations/writes/build-change-state.ts';
import { buildEdit } from './operations/writes/build-edit.ts';
import { buildForget } from './operations/writes/build-forget.ts';
import { buildPin } from './operations/writes/build-pin.ts';
import { buildRemember } from './operations/writes/build-remember.ts';
import { MEMORY_MIGRATIONS } from './schema/memory-migrations.ts';
import { MEMORY_PHRASES } from './search/memory-phrases.ts';
import { MEMORY_TEXTS } from './search/memory-texts.ts';
import { memoryFactsProjection } from './state/memory-facts-projection.ts';
import type { MemoryOptions, MemoryTables } from './types.ts';
import { buildLapseWorker } from './workers/build-lapse-worker.ts';

// Text and labels never reach a table: they stay in each version's sealed body. Each call builds
// its own kit, so every host installs a fresh memory feature.
export function memory(options: MemoryOptions) {
  const items = buildMemoryItems();

  const kit = defineFeature<MemoryTables>()({
    name: 'memory',
    subjects: { item: { shortIDPrefix: 'mem', forget: 'plain' } },
    migrations: [...items.migrations, ...MEMORY_MIGRATIONS],
    uses: { search: search.use(MEMORY_TEXTS), phrases: search.use(MEMORY_PHRASES) },
  });

  const parts: MemoryParts = {
    items,
    search: kit.uses.search,
    phrases: kit.uses.phrases,
    isOwner: options.isOwner,
    ownerName: options.ownerName,
    pinnedCoreTokens: options.pinnedCoreTokens ?? DEFAULT_PINNED_CORE_TOKENS,
  };

  return {
    feature: kit.feature({
      about: 'store, change and retire the facts you keep in memory.',
      operations: {
        'memory.remember': kit.operation(buildRemember(parts)),
        'memory.edit': kit.operation(buildEdit(parts)),
        'memory.retire': kit.operation(buildChangeState('retire', parts)),
        'memory.restore': kit.operation(buildChangeState('restore', parts)),
        'memory.pin': kit.operation(buildPin(parts)),
        'memory.forget': kit.operation(buildForget(parts)),
        'memory.notices': kit.operation(buildNotices(parts)),
        'memory.undo': kit.operation(buildUndo(parts)),
        'memory.recall': kit.operation(buildRecall(parts)),
        'memory.context': kit.operation(buildContext(parts)),
      },
      projections: [kit.projection(items.projection), kit.projection(memoryFactsProjection)],
      workers: [kit.worker(buildLapseWorker(items))],
    }),

    // What another feature's page shows of an item, and searches to pick one. Neither records that a
    // fact was surfaced.
    describeItem: kit.readPort((tx, action: ActionOrigin, item: SubjectRef) =>
      describeItem(tx, parts, action, item),
    ),
    itemSearch: {
      encode: parts.search.encodeQuery,
      read: kit.readPort((tx, query: string, encoded: QueryVector) =>
        readMatchingItems(tx, parts, query, encoded),
      ),
    },
  };
}
