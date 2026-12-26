import type { SubjectRef } from '@heynixie/kernel';
import type { ChangeOptions } from '@heynixie/versions';
import { CITES_ROLE, MEMORY_CLEAR_KEY } from '../../constants.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import type { MemoryClear, Provenance, VersionWriter } from '../../types.ts';

export interface VersionFacts {
  readonly body: StoredBody;
  readonly provenance: Provenance;

  // Who wrote the words, which a change of the labels alone leaves as they were.
  readonly writer: VersionWriter;
  readonly wordsVersion: number;
  readonly editedVersion: number;

  // Whether the owner approved the words on a card.
  readonly isApproved: boolean;

  // Who made the change, or null for one that is part of another, which gives no notice and no news.
  readonly maker: VersionWriter | null;
  readonly moveID?: string;
}

// The options of a change to a version's content: a cites reference to each source, and the clear
// facts that memory's projection reads.
export function buildVersionOptions(facts: VersionFacts): ChangeOptions {
  const body = facts.body;

  return {
    references: body.sources.map((target: SubjectRef) => ({ role: CITES_ROLE, target })),
    clear: {
      [MEMORY_CLEAR_KEY]: {
        subject: body.subject,
        provenance: facts.provenance,
        untilMs: body.untilMs,
        wordsVersion: facts.wordsVersion,
        ...(facts.editedVersion === facts.wordsVersion
          ? {}
          : { editedVersion: facts.editedVersion }),
        ...(facts.isApproved ? { isApproved: true } : {}),
        writer: { ...facts.writer },
        ...(facts.maker === null
          ? {}
          : { byOwner: facts.maker.byOwner, threadID: facts.maker.threadID }),
        ...(facts.moveID === undefined ? {} : { moveID: facts.moveID }),
      } satisfies MemoryClear,
    },
  };
}
