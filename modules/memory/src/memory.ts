import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, Actor, SubjectRef } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import type { QueryVector } from '@heynixie/search';
import { SYSTEM_FLAG } from '@heynixie/versions';
import { DEFAULT_INDEX_SETTINGS, DEFAULT_TRIGGER_SETTINGS } from './constants.ts';
import { buildMemoryItems } from './items/build-memory-items.ts';
import { buildNotices } from './operations/notices/build-notices.ts';
import { buildUndo } from './operations/notices/build-undo.ts';
import { buildContext } from './operations/reads/build-context.ts';
import { buildListUnused } from './operations/reads/build-list-unused.ts';
import { buildList } from './operations/reads/build-list.ts';
import { buildReadVersions } from './operations/reads/build-read-versions.ts';
import { buildRecall } from './operations/reads/build-recall.ts';
import type { MemoryParts } from './operations/types.ts';
import { buildChangeState } from './operations/writes/build-change-state.ts';
import { buildEdit } from './operations/writes/build-edit.ts';
import { buildForget } from './operations/writes/build-forget.ts';
import { buildMarkSystem } from './operations/writes/build-mark-system.ts';
import { buildMoveTopic } from './operations/writes/build-move-topic.ts';
import { buildRemember } from './operations/writes/build-remember.ts';
import { readFoundItems } from './ports/read-found-items.ts';
import { readIndexText } from './ports/read-index-text.ts';
import { readIsItemHidden } from './ports/read-is-item-hidden.ts';
import { readIsItemRetired } from './ports/read-is-item-retired.ts';
import { readItemGist } from './ports/read-item-gist.ts';
import { readItemText } from './ports/read-item-text.ts';
import { MEMORY_MIGRATIONS } from './schema/memory-migrations.ts';
import { MEMORY_PHRASES } from './search/memory-phrases.ts';
import { MEMORY_TEXTS } from './search/memory-texts.ts';
import { createMemoryLabels } from './state/create-memory-labels.ts';
import { memoryFactsProjection } from './state/memory-facts-projection.ts';
import { memoryHeldProjection } from './state/memory-held-projection.ts';
import { memoryScoresProjection } from './state/memory-scores-projection.ts';
import { memoryUsageProjection } from './state/memory-usage-projection.ts';
import type { MemoryOptions, MemoryTables } from './types.ts';
import { buildLapseWorker } from './workers/build-lapse-worker.ts';

// Text and labels never reach a table: they stay in each version's sealed body, and the gists and
// topics in memory too. Each call builds its own kit, so every host installs a fresh memory feature.
export function memory(options: MemoryOptions) {
  const items = buildMemoryItems();
  const labels = createMemoryLabels();

  const kit = defineFeature<MemoryTables>()({
    name: 'memory',
    subjects: { item: { shortIDPrefix: 'mem', forget: 'never' } },
    migrations: [...items.migrations, ...MEMORY_MIGRATIONS],
    uses: { search: search.use(MEMORY_TEXTS), phrases: search.use(MEMORY_PHRASES) },
  });

  const parts: MemoryParts = {
    ...options,
    items,
    labels,
    search: kit.uses.search,
    phrases: kit.uses.phrases,
    index: { ...DEFAULT_INDEX_SETTINGS, ...options.index },
    triggers: { ...DEFAULT_TRIGGER_SETTINGS, ...options.triggers },
  };

  const feature = kit.feature({
    about: 'store, change and retire the facts you keep in memory.',
    operations: {
      'memory.remember': kit.operation(buildRemember(parts)),
      'memory.edit': kit.operation(buildEdit(parts)),
      'memory.retire': kit.operation(buildChangeState('retire', parts)),
      'memory.restore': kit.operation(buildChangeState('restore', parts)),
      'memory.forget': kit.operation(buildForget(parts)),
      'memory.mark-system': kit.operation(buildMarkSystem(parts)),
      'memory.notices': kit.operation(buildNotices(parts)),
      'memory.undo': kit.operation(buildUndo(parts)),
      'memory.recall': kit.operation(buildRecall(parts)),
      'memory.context': kit.operation(buildContext(parts)),
      'memory.move-topic': kit.operation(buildMoveTopic(parts)),
      'memory.list-unused': kit.operation(buildListUnused(parts)),
      'memory.list': kit.operation(buildList(parts)),
      'memory.read-versions': kit.operation(buildReadVersions(parts)),
    },
    projections: [
      kit.projection(items.projection),
      kit.projection(memoryFactsProjection),
      kit.projection(memoryUsageProjection),
      kit.projection(memoryHeldProjection),
      kit.projection(memoryScoresProjection),
    ],
    inMemory: [labels.projection],
    workers: [kit.worker(buildLapseWorker(items))],
  });

  return {
    writeSystemBefore: kit.port((tx, seq: number) => items.writeFlagsBefore(tx, SYSTEM_FLAG, seq)),
    feature,

    // The memory index as words, for a feature that opens a model's session outside a thread's
    // context. It records no use of any item.
    readIndexText: kit.readPort(async (tx, actor: Pick<Actor, 'id'>, canRecall: boolean) => {
      const text = await readIndexText(tx, parts, actor, canRecall);

      return text === null ? null : options.scrubText(text);
    }),

    // An item's whole text, for a feature that shows its own link to it to the owner.
    describeItem: kit.readPort((tx, action: Pick<ActionOrigin, 'actor'>, item: SubjectRef) =>
      readItemText(tx, parts, action, item),
    ),

    // The search that a feature offers the owner to pick an item. Encode the query before the
    // transaction, as an operation's prepare does.
    itemSearch: {
      encode: (query: string) => parts.search.encodeQuery(query.trim()),
      read: kit.readPort(
        (tx, action: Pick<ActionOrigin, 'actor'>, query: string, encoded: QueryVector) =>
          readFoundItems(tx, parts, { actor: action.actor, query, encoded }),
      ),
    },

    // The one line that stands for an item, for a feature that names it.
    readGist: kit.readPort(
      (tx, action: Pick<ActionOrigin, 'actor' | 'mayUse'> | null, item: SubjectRef) =>
        readItemGist(tx, parts, action, item),
    ),
    readIsRetired: kit.readPort(
      (tx, action: Pick<ActionOrigin, 'actor' | 'mayUse'>, item: SubjectRef) =>
        readIsItemRetired(tx, parts, action, item),
    ),

    // Whether an item is one that this actor can't find or open.
    readIsHidden: kit.readPort((tx, actor: Pick<Actor, 'id'>, item: SubjectRef) =>
      readIsItemHidden(tx, parts, actor, item),
    ),
  };
}
