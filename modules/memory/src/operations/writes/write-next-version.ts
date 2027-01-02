import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import type { StoredBody } from '../../items/build-memory-items.ts';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readProvenance } from '../../items/read-provenance.ts';
import { readWriter } from '../../items/read-writer.ts';
import type { FactsTable, MemoryScope, Provenance, VersionWriter } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { buildVersionOptions } from './build-version-options.ts';
import type { VersionFacts } from './build-version-options.ts';
import { pickWriteOutcome } from './pick-write-outcome.ts';
import type { WriteOutcome } from './pick-write-outcome.ts';
import { toNoticeWriter } from './to-notice-writer.ts';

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

  const writing =
    change.moveID === undefined && change.isPart !== true ? toNoticeWriter(tx, maker) : tx;

  const result = await parts.items.edit(
    writing,
    item.item,
    { base: item.version, body: next },
    buildVersionOptions({
      body: next,
      provenance: await readNextProvenance(tx, parts, change, maker),
      writer,
      wordsVersion,
      ...pickEditFacts(tx, change, wordsVersion),
      maker: change.isPart === true ? null : maker,
      ...(change.moveID === undefined ? {} : { moveID: change.moveID }),
    }),
  );

  const outcome = pickWriteOutcome(result, item.shortID, parts.ownerName);

  return outcome.kind === 'refused' ? outcome : { ...outcome, wordsVersion };
}

// Whose words the next version holds. New words are judged again, and so are the same words with new
// sources, over all the sources that the item then has. A change of the rest keeps the answer.
function readNextProvenance(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  change: NextVersion,
  maker: VersionWriter,
): Promise<Provenance> {
  const next = change.next;
  const body = change.found.item.body;

  if (next.text !== body.text) {
    return readProvenance(tx, parts, maker, next.sources);
  }

  const held = new Set(body.sources.map((source) => `${source.type}:${source.id}`));

  const hasJoined = next.sources.some((source) => !held.has(`${source.type}:${source.id}`));

  return hasJoined
    ? readProvenance(tx, parts, { byOwner: false }, next.sources)
    : Promise.resolve(change.found.facts.provenance);
}

// An approval stands for the words it was given for, and the edit date for the last edit. A change of
// the labels alone moves neither, and nor does a restore that drops a passed end time.
function pickEditFacts(
  tx: ApplyTx<MemoryScope, NoIntent>,
  change: NextVersion,
  wordsVersion: number,
): Pick<VersionFacts, 'isApproved' | 'editedVersion'> {
  const facts = change.found.facts;

  return {
    isApproved:
      change.next.text === change.found.item.body.text
        ? facts.is_approved === 1
        : tx.action.approvedBy !== null,
    editedVersion:
      wordsVersion === facts.words_version || change.isPart === true
        ? facts.edited_version
        : wordsVersion,
  };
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
