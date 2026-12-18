import { defineFeature } from '@heynixie/kernel';
import type { InstalledUse, Service } from '@heynixie/kernel';
import { createSearch } from '../create-search.ts';
import type { Search } from '../create-search.ts';
import type { EncodeWorker, OwnerSearch, SearchOptions } from '../types.ts';
import { closeSearch } from './close-search.ts';
import { SEARCH_SERVICE, isSearched, searchableKey } from './searchable-key.ts';
import type { SearchableParts } from './searchable-key.ts';

interface SearchedFeature {
  readonly feature: string;
  readonly parts: SearchableParts;
  readonly search: OwnerSearch;
}

// The search service: one encoder for every feature, and an index for each use. Keyword search works
// before the encoder has loaded, because a worker opens it.
export function search(options: Omit<SearchOptions, 'owners'>): Service<typeof SEARCH_SERVICE> {
  const running: { search: Search | null; features: readonly SearchedFeature[] } = {
    search: null,
    features: [],
  };

  const kit = defineFeature<object>()({ name: SEARCH_SERVICE, subjects: {}, migrations: [] });

  return {
    key: SEARCH_SERVICE,
    owner: kit.feature({ operations: {} }),
    access: {
      read: (tx) => ({ derived: tx.derived }),
      write: (tx) => ({ derived: tx.derived, afterCommit: tx.afterCommit }),
    },
    inMemory: (uses) => {
      const named = uses.flatMap((installed) => readSearched(installed));

      const created = createSearch({
        ...options,
        owners: named.map((entry) => ({
          owner: entry.feature,
          ...(entry.parts.name === undefined ? {} : { name: entry.parts.name }),
          declarations: entry.parts.declarations,
        })),
      });

      running.search = created;

      running.features = named.map((entry) => ({
        feature: entry.feature,
        parts: entry.parts,
        search: created.for(entry.feature, entry.parts.name),
      }));

      for (const entry of running.features) {
        entry.parts.attach(entry.search);
      }

      return running.features.map((entry) => ({
        feature: entry.feature,
        projection: entry.search.feed,
      }));
    },
    start: (_uses, context) => ({
      workers: running.features.map((entry) => buildEncodeWorker(entry)),
      stop: (timeoutMs) =>
        running.search === null
          ? Promise.resolve([])
          : closeSearch(running.search, { clock: context.clock, timeoutMs }),
    }),
  };
}

function readSearched(installed: InstalledUse): Omit<SearchedFeature, 'search'>[] {
  const use: object = installed.use;

  return isSearched(use) ? [{ feature: installed.feature, parts: use[searchableKey] }] : [];
}

type ServiceWorker = NonNullable<ReturnType<Service['start']>['workers']>[number];

// Encodes as the feature whose events these are, so their vectors stay its own derived attachments.
function buildEncodeWorker(entry: SearchedFeature) {
  const worker: EncodeWorker = entry.search.encodeWorker;

  return {
    name: `${entry.feature}-${worker.name}`,
    everyMs: worker.everyMs,
    runsWhileHeld: worker.runsWhileHeld,
    work: (context: Parameters<NonNullable<ServiceWorker['work']>>[0]) =>
      worker.work({
        atMs: context.atMs,
        signal: context.signal,
        read: (work) => context.read((tx) => work(entry.parts.readBinding().enterRead(tx.wired))),
        write: (work) => context.write((tx) => entry.parts.readBinding().runPort(tx.wired, work)),
      }),
  };
}
