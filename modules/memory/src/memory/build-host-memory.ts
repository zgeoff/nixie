import type { MemorySubjectCounts } from '@heynixie/db/migration';
import type { ForgetStatus, MemoryStore, Provenance, VersionRef } from '../types';
import { TextLimitError } from '../utils/error/text-limit-error';
import type { ItemHistory } from '../view/memory-view';
import { findTextLimitError } from '../write/find-text-limit-error';

export type HostMemoryStore = Pick<
  MemoryStore,
  | 'remember'
  | 'retire'
  | 'restore'
  | 'pin'
  | 'forget'
  | 'forgetAll'
  | 'finishForgets'
  | 'readHistory'
  | 'readSubjectCounts'
>;

export interface HostMemory {
  readonly readHistory: (itemID: string) => Promise<ItemHistory | null>;
  readonly edit: (target: VersionRef, text: string) => Promise<VersionRef>;
  readonly retire: (target: VersionRef) => Promise<VersionRef>;
  readonly restore: (target: VersionRef) => Promise<VersionRef>;
  readonly pin: (itemID: string, isPinned: boolean) => Promise<void>;

  readonly forget: (target: VersionRef) => Promise<ForgetStatus>;

  readonly forgetAll: () => Promise<ForgetStatus>;
  readonly readSubjectCounts: () => Promise<MemorySubjectCounts>;
}

const ownerProvenance: Provenance = {
  origin: 'owner',
  source: 'owner',
  taskID: null,
  proposalID: null,
  checks: null,
  model: null,
};

export function buildHostMemory(store: HostMemoryStore): HostMemory {
  return {
    readHistory: (itemID) => store.readHistory(itemID),
    edit: async (target, text) => {
      const history = await store.readHistory(target.itemID);

      const limitError = findTextLimitError(text, history?.subject ?? 'owner');

      if (limitError !== null) {
        throw new TextLimitError(limitError);
      }

      return store.remember({ text, target, provenance: ownerProvenance });
    },
    retire: (target) => store.retire({ target, provenance: ownerProvenance }),
    restore: (target) => store.restore({ target, provenance: ownerProvenance }),
    pin: (itemID, isPinned) => store.pin({ itemID, isPinned, provenance: ownerProvenance }),
    forget: async (target) => {
      await store.forget({ target, provenance: ownerProvenance });

      return store.finishForgets([target.itemID]);
    },
    forgetAll: async () => {
      const itemIDs = await store.forgetAll({ provenance: ownerProvenance });

      return store.finishForgets(itemIDs);
    },
    readSubjectCounts: () => store.readSubjectCounts(),
  };
}
