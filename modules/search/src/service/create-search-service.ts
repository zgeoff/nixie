import { defineFeature } from '@heynixie/kernel';
import type { AnyScope, InstalledUse, Service, Worker } from '@heynixie/kernel';
import { createSearch } from '../create-search.ts';
import type { Search } from '../create-search.ts';
import { findDeclarationIssue } from '../owners/find-declaration-issue.ts';
import type { OwnerSearch, SearchOptions, SearchOwner } from '../types.ts';
import { SEARCH_SERVICE, attachKey, pickAttachable } from './attach-key.ts';
import type { AttachedParts } from './attach-key.ts';
import { closeSearch } from './close-search.ts';

export type SearchServiceOptions = Omit<SearchOptions, 'owners'>;

export interface SearchService extends Service<typeof SEARCH_SERVICE> {
  // Closes the search that the host built from the uses, for a host whose start never ran or was
  // refused, such as staging. A stop closes it through the service's own stop. Any later call
  // waits for the same close.
  readonly close: () => Promise<void>;
}

interface AttachedUse {
  readonly feature: string;
  readonly parts: AttachedParts;
  readonly search: OwnerSearch;
}

interface BuiltSearch {
  readonly search: Search;
  readonly uses: readonly AttachedUse[];
  readonly releases: readonly (() => void)[];
  closing: Promise<void> | null;
}

// The search service: one encoder for every feature, and an index for each use. Keyword search works
// before the encoder loads, because only an encode worker's round opens the encoder.
export function createSearchService(options: SearchServiceOptions): SearchService {
  const current: { built: BuiltSearch | null } = { built: null };
  const kit = defineFeature()({ name: SEARCH_SERVICE, subjects: {}, migrations: [] });

  return {
    key: SEARCH_SERVICE,
    owner: kit.feature({ operations: {} }),
    access: {
      read: (tx) => ({ derived: tx.derived }),
      write: (tx) => ({ derived: tx.derived, afterCommit: tx.afterCommit }),
    },
    check: findUseIssue,

    // The kernel builds the projections at staging and again at start, each time over a fresh
    // search. The one replaced never started, so closing it frees only its keyword indexes.
    inMemory: (uses) => {
      const replaced = current.built;

      if (replaced !== null) {
        void closeReplaced(replaced);
      }

      const built = openSearch(options, uses);

      current.built = built;

      return built.uses.map((use) => ({ feature: use.feature, projection: use.search.feed }));
    },
    start: (_uses, context) => {
      const built = current.built;

      return {
        workers: built?.uses.map((use) => buildEncodeWorker(use)) ?? [],
        stop: (timeoutMs) =>
          built === null
            ? Promise.resolve([])
            : closeSearch(
                { close: () => closeBuilt(built) },
                { clock: context.clock, log: context.log, timeoutMs },
              ),
      };
    },
    close: () => (current.built === null ? Promise.resolve() : closeBuilt(current.built)),
  };
}

// Refuses, before anything migrates, a use that search.use() did not build and declarations that
// search would refuse.
function findUseIssue(uses: readonly InstalledUse[]): string | null {
  const owners: SearchOwner[] = [];

  for (const installed of uses) {
    const use = pickAttachable(installed);

    if (use === null) {
      return `${installed.feature} names a search use that search.use() did not build`;
    }

    owners.push(toSearchOwner(installed.feature, use[attachKey]));
  }

  return findDeclarationIssue(owners) ?? null;
}

function toSearchOwner(feature: string, parts: AttachedParts): SearchOwner {
  return {
    owner: feature,
    ...(parts.name === undefined ? {} : { name: parts.name }),
    ...(parts.keepsFunctionWords === true ? { keepsFunctionWords: true } : {}),
    declarations: parts.declarations,
  };
}

// The replaced search never opened its encoder, so its close frees only keyword indexes, and a
// failure there leaves nothing for the host to report.
async function closeReplaced(built: BuiltSearch): Promise<void> {
  try {
    await closeBuilt(built);
  } catch {
    // nothing to report: see above
  }
}

function closeBuilt(built: BuiltSearch): Promise<void> {
  if (built.closing === null) {
    for (const release of built.releases) {
      release();
    }

    built.closing = built.search.close();
  }

  return built.closing;
}

function openSearch(options: SearchServiceOptions, uses: readonly InstalledUse[]): BuiltSearch {
  const attached = uses.flatMap((installed) => {
    const use = pickAttachable(installed);

    return use === null ? [] : [{ feature: installed.feature, parts: use[attachKey] }];
  });

  const search = createSearch({
    ...options,
    owners: attached.map((use) => toSearchOwner(use.feature, use.parts)),
  });

  const searched: AttachedUse[] = attached.map((use) => ({
    feature: use.feature,
    parts: use.parts,
    search: search.for(use.feature, use.parts.name),
  }));

  return {
    search,
    uses: searched,
    releases: searched.map((use) => use.parts.attach(use.search)),
    closing: null,
  };
}

// Encodes as the feature whose events these are, so the vectors are that feature's own derived
// attachments, and a forget of its events takes them.
function buildEncodeWorker(use: AttachedUse): Worker<AnyScope> {
  const worker = use.search.encodeWorker;

  return {
    name: `${use.feature}-${worker.name}`,
    everyMs: worker.everyMs,
    runsWhileHeld: worker.runsWhileHeld,
    work: (context) =>
      worker.work({
        atMs: context.atMs,
        closing: context.closing,
        signal: context.signal,
        read: (work) => context.read((tx) => work(use.parts.readBinding().enterRead(tx.wired))),
        write: (work) => context.write((tx) => use.parts.readBinding().runPort(tx.wired, work)),
      }),
  };
}
