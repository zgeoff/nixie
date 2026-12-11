import { buildItemIDStore } from '../item/build-item-id-store';
import { buildItemErasable } from '../item/erasure/build-item-erasable';
import { readLabelEntries } from '../label/read-label-entries';
import { runLabelBackfill } from '../label/run-label-backfill';
import { buildMomentErasable } from '../moment/erasure/build-moment-erasable';
import type { MomentStore } from '../moment/store/build-moment-store';
import { buildMomentStore } from '../moment/store/build-moment-store';
import { startStoreIndexes } from '../moment/store/start-store-indexes';
import type { UpdatedIndexes } from '../moment/store/update-store-indexes';
import { updateStoreIndexes } from '../moment/store/update-store-indexes';
import { memoryItemErasableDescriptor } from '../record/memory-item-erasable-descriptor';
import { momentErasableDescriptor } from '../record/moment-erasable-descriptor';
import type { ItemIDStore, MemoryContext, MemoryStore, StoreParts } from '../types';
import type { LapsedMemoryProposal } from '../upgrade/lapse-open-proposals';
import { lapseOpenProposals, listOpenProposals } from '../upgrade/lapse-open-proposals';
import { makeDeliveryLock } from '../utils/make-delivery-lock';
import { buildMemoryStore } from './build-memory-store';
import type { MemoryWriter } from './build-memory-writer';
import { buildMemoryWriter } from './build-memory-writer';
import { removeLeftKeys } from './remove-left-keys';

export interface StartedMemoryStore extends MemoryStore, MemoryWriter, ItemIDStore {
  readonly moments: MomentStore;

  // Lists each memory proposal that an older release left open, and lapses each one.
  readonly listOpenProposals: () => Promise<readonly LapsedMemoryProposal[]>;
  readonly lapseOpenProposals: () => Promise<void>;

  readonly waitForSemanticIndex: () => Promise<boolean>;
  readonly stop: () => Promise<void>;
}

export async function startMemoryStore(context: MemoryContext): Promise<StartedMemoryStore> {
  const indexes = await startStoreIndexes(context);

  const parts: StoreParts = { context, ...indexes, lock: makeDeliveryLock() };

  const updated = await runStartSteps(parts);

  const erasure =
    context.erasure?.register({
      ...memoryItemErasableDescriptor,
      ...buildItemErasable(parts),
    }) ?? null;

  return {
    ...buildMemoryStore(parts, erasure),
    ...buildItemIDStore(parts),
    ...buildMemoryWriter(parts),
    moments: buildMomentStore(
      context,
      parts.moments,
      context.erasure?.register({
        ...momentErasableDescriptor,
        ...buildMomentErasable(context, parts.moments, context.logIndex),
      }) ?? null,
    ),
    listOpenProposals: () => listOpenProposals(parts),
    lapseOpenProposals: () => lapseOpenProposals(parts),
    waitForSemanticIndex: async () => {
      const isReady = await updated.rebuilt;

      await Promise.all([
        parts.vectors?.waitForIdle(),
        parts.triggers.waitForIdle(),
        parts.moments.vectors?.waitForIdle(),
      ]);

      return isReady;
    },
    stop: () => parts.lock(() => stopIndexes(parts)),
  };
}

async function runStartSteps(parts: StoreParts): Promise<UpdatedIndexes> {
  try {
    await removeLeftKeys(parts);

    const entries = await readLabelEntries(parts);

    parts.labels.replaceAll(entries);

    await runLabelBackfill(parts);

    return await updateStoreIndexes(parts);
  } catch (error) {
    await stopIndexes(parts);

    throw error;
  }
}

async function stopIndexes(parts: StoreParts): Promise<void> {
  await Promise.all([
    parts.index.stop(),
    parts.triggers.stop(),
    parts.vectors?.stop(),
    parts.moments.vectors?.stop(),
  ]);
}
