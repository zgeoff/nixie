import { buildImportRecords } from '@heynixie/versions/import';
import type { ImportBuild, ImportedStamp, ImportedVersion } from '@heynixie/versions/import';
import { CITES_ROLE, MEMORY_CLEAR_KEY, PINNED_FLAG } from '../constants.ts';
import { buildMemoryItems } from '../items/build-memory-items.ts';
import type { StoredBody } from '../items/build-memory-items.ts';
import type { MemoryClear, MemorySubject, Provenance } from '../types.ts';

export interface MemoryImportVersion extends ImportedStamp {
  readonly subject: MemorySubject;
  readonly provenance: Provenance;
  readonly untilMs: number | null;
  readonly sources: StoredBody['sources'];
  readonly content:
    | {
        readonly kind: 'present';
        readonly text: string;
        readonly gist: string;
        readonly topic: string;
        readonly triggers: readonly string[];
      }
    | { readonly kind: 'erased'; readonly erasedAtMs: number | null };
}

export interface MemoryImportItem {
  readonly itemID: string;
  readonly shortID: string;

  // The first version the source still holds; each later version follows it by one.
  readonly firstVersion: number;
  readonly versions: readonly [MemoryImportVersion, ...MemoryImportVersion[]];
  readonly pinned: ImportedStamp | null;
  readonly retired: ImportedStamp | null;
}

// The event log's import records for one memory item, as memory's own operations would have
// written them: each version's clear facts and a cites reference to each source. An erased
// version keeps its place and its facts, and arrives with no content.
export function buildMemoryImport(item: MemoryImportItem): ImportBuild {
  const [first, ...rest] = item.versions;

  return buildImportRecords(buildMemoryItems(), {
    itemID: item.itemID,
    shortID: item.shortID,
    firstVersion: item.firstVersion,
    versions: [toImportedVersion(first), ...rest.map((version) => toImportedVersion(version))],
    flags: item.pinned === null ? [] : [{ ...item.pinned, name: PINNED_FLAG }],
    retired: item.retired,
  });
}

function toImportedVersion(version: MemoryImportVersion): ImportedVersion<StoredBody> {
  const sources = version.sources.map((source) => ({ ...source }));

  return {
    eventID: version.eventID,
    atMs: version.atMs,
    actorID: version.actorID,
    references: sources.map((target) => ({ role: CITES_ROLE, target })),
    clear: {
      [MEMORY_CLEAR_KEY]: {
        subject: version.subject,
        provenance: version.provenance,
        untilMs: version.untilMs,
      } satisfies MemoryClear,
    },
    content:
      version.content.kind === 'erased'
        ? version.content
        : {
            kind: 'present',
            body: {
              text: version.content.text,
              gist: version.content.gist,
              topic: version.content.topic,
              triggers: [...version.content.triggers],
              subject: version.subject,
              untilMs: version.untilMs,
              sources,
            },
          },
  };
}
