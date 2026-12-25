import { buildImportRecords } from '@heynixie/versions/import';
import type { ImportBuild, ImportedStamp, ImportedVersion } from '@heynixie/versions/import';
import { CITES_ROLE, MEMORY_CLEAR_KEY, PINNED_FLAG } from '../constants.ts';
import { buildMemoryItems } from '../items/build-memory-items.ts';
import type { StoredBody } from '../items/build-memory-items.ts';
import type { MemoryClear, MemorySubject, Provenance, VersionWriter } from '../types.ts';

export interface MemoryImportVersion extends ImportedStamp {
  readonly subject: MemorySubject;
  readonly provenance: Provenance;
  readonly untilMs: number | null;
  readonly sources: StoredBody['sources'];
  readonly writer: VersionWriter;
  readonly content:
    | {
        readonly kind: 'present';
        readonly text: string;
        readonly gist: string;
        readonly topic: string;
        readonly triggers: readonly string[];
        readonly quote?: string;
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
  const wordsVersions = collectWordsVersions(item);

  return buildImportRecords(buildMemoryItems(), {
    itemID: item.itemID,
    shortID: item.shortID,
    firstVersion: item.firstVersion,
    versions: [
      toImportedVersion(first, wordsVersions[0] ?? item.firstVersion),
      ...rest.map((version, index) =>
        toImportedVersion(version, wordsVersions[index + 1] ?? item.firstVersion),
      ),
    ],
    flags: item.pinned === null ? [] : [{ ...item.pinned, name: PINNED_FLAG }],
    retired: item.retired,
  });
}

// For each version, the last one up to it that changed the text or the end time. An erased version
// counts as a change, because its text can't be compared.
function collectWordsVersions(item: MemoryImportItem): readonly number[] {
  const found: number[] = [];

  for (const [index, version] of item.versions.entries()) {
    const before = item.versions[index - 1];

    const isSame =
      before?.content.kind === 'present' &&
      version.content.kind === 'present' &&
      before.content.text === version.content.text &&
      before.untilMs === version.untilMs &&
      !(before.provenance === 'owner' && version.provenance === 'untrusted');

    const wordsVersion = isSame
      ? (found[index - 1] ?? item.firstVersion)
      : item.firstVersion + index;

    found.push(wordsVersion);
  }

  return found;
}

function toImportedVersion(
  version: MemoryImportVersion,
  wordsVersion: number,
): ImportedVersion<StoredBody> {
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
        labelsProvenance: version.provenance,
        untilMs: version.untilMs,
        writer: { ...version.writer },
        wordsVersion,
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
              ...(version.content.quote === undefined ? {} : { quote: version.content.quote }),
            },
          },
  };
}
