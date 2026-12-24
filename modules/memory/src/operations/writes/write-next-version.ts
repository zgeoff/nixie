import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import type { StoredBody } from '../../items/build-memory-items.ts';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readProvenance } from '../../items/read-provenance.ts';
import { readWriter } from '../../items/read-writer.ts';
import type { FactsTable, MemoryScope, Provenance, VersionWriter } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { buildVersionOptions } from './build-version-options.ts';
import { pickWriteOutcome } from './pick-write-outcome.ts';
import type { WriteOutcome } from './pick-write-outcome.ts';

export interface NextVersion {
  readonly found: FoundItem;
  readonly next: StoredBody;
  readonly moveID?: string;

  // Whether another change of the same action gives the notice and the news.
  readonly isPart?: true;
}

export type VersionOutcome =
  | (Extract<WriteOutcome, { kind: 'written' }> & { readonly wordsVersion: number })
  | Extract<WriteOutcome, { kind: 'refused' }>;

// Writes a version over the one that was read. A change of the labels alone leaves whose words they
// are, and the version that last changed them.
export async function writeNextVersion(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  change: NextVersion,
): Promise<VersionOutcome> {
  const item = change.found.item;
  const next = change.next;

  const maker = await readWriter(tx, parts);

  const writer = next.text === item.body.text ? toWriter(change.found.facts) : maker;
  const wordsVersion = pickWordsVersion(change.found, next);

  const result = await parts.items.edit(
    tx,
    item.item,
    { base: item.version, body: next },
    buildVersionOptions({
      body: next,
      provenance: await readNextProvenance(tx, parts, change, maker),
      writer,
      wordsVersion,
      maker: change.isPart === true ? null : maker,
      ...(change.moveID === undefined ? {} : { moveID: change.moveID }),
    }),
  );

  const outcome = pickWriteOutcome(result, item.shortID, parts.ownerName);

  return outcome.kind === 'refused' ? outcome : { ...outcome, wordsVersion };
}

// Whose words the next version holds. Words that stay keep the answer they had, and a source that
// joins them has to be the user's own too.
function readNextProvenance(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  change: NextVersion,
  maker: VersionWriter,
): Promise<Provenance> {
  const next = change.next;
  const facts = change.found.facts;
  const body = change.found.item.body;

  if (next.text !== body.text) {
    return readProvenance(tx, parts, maker, next.sources);
  }

  const held = new Set(body.sources.map((source) => `${source.type}:${source.id}`));

  const joined = next.sources.filter((source) => !held.has(`${source.type}:${source.id}`));

  return facts.provenance === 'untrusted' || joined.length === 0
    ? Promise.resolve(facts.provenance)
    : readProvenance(tx, parts, { ...maker, byOwner: false }, joined);
}

export function toWriter(facts: FactsTable): VersionWriter {
  return { byOwner: facts.is_by_owner === 1, threadID: facts.thread_id, model: facts.model };
}

// The version that last changed the text or the end time, once next follows the item's version.
export function pickWordsVersion(found: FoundItem, next: StoredBody): number {
  const body = found.item.body;

  return next.text === body.text && next.untilMs === body.untilMs
    ? found.facts.words_version
    : found.item.version + 1;
}
