import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import type { StoredBody } from '../../items/build-memory-items.ts';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readProvenance, readSourcesProvenance } from '../../items/read-provenance.ts';
import { readWriter } from '../../items/read-writer.ts';
import type { FactsTable, MemoryScope, Provenance, VersionWriter } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { buildVersionOptions } from './build-version-options.ts';
import { pickWriteOutcome } from './pick-write-outcome.ts';
import type { WriteOutcome } from './pick-write-outcome.ts';
import { pickWrittenBody } from './pick-written-body.ts';

export interface NextVersion {
  readonly found: FoundItem;
  readonly next: StoredBody;
  readonly moveID?: string;

  // Whether the change sets the gist, the topic and the triggers.
  readonly setsLabels?: boolean;

  // Whether a fact from other sources joins this one.
  readonly joinsOutside?: boolean;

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

  const maker = await readWriter(tx, parts);

  const next = pickWrittenBody(item.body, change.next, maker.byOwner);
  const writer = next.text === item.body.text ? toWriter(change.found.facts) : maker;

  const nextProvenance = await readNextProvenance(tx, parts, change, maker);

  const wordsVersion = pickWordsVersion(change.found, next, nextProvenance.provenance);

  const result = await parts.items.edit(
    tx,
    item.item,
    { base: item.version, body: next },
    buildVersionOptions({
      body: next,
      ...nextProvenance,
      writer,
      wordsVersion,
      maker: change.isPart === true ? null : maker,
      ...(change.moveID === undefined ? {} : { moveID: change.moveID }),
    }),
  );

  const outcome = pickWriteOutcome(result, item.shortID, parts.ownerName);

  return outcome.kind === 'refused' ? outcome : { ...outcome, wordsVersion };
}

interface NextProvenance {
  readonly provenance: Provenance;
  readonly labelsProvenance: Provenance;
}

async function readNextProvenance(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  change: NextVersion,
  maker: VersionWriter,
): Promise<NextProvenance> {
  return {
    provenance: await readTextProvenance(tx, parts, change, maker),
    labelsProvenance: await readLabelsProvenance(tx, parts, change, maker),
  };
}

// Whose words the next version holds. Only the owner makes a fact theirs, with a correction that also
// sets every label, so they saw all of it. Any other change can only take that away.
function readTextProvenance(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  change: NextVersion,
  maker: VersionWriter,
): Promise<Provenance> {
  const next = change.next;
  const body = change.found.item.body;
  const hasNewText = next.text !== body.text;

  if (maker.byOwner && hasNewText && change.setsLabels === true) {
    return Promise.resolve('owner');
  }

  if (change.found.facts.provenance === 'untrusted' || change.joinsOutside === true) {
    return Promise.resolve('untrusted');
  }

  if (hasNewText) {
    return readProvenance(tx, parts, maker, next.sources);
  }

  const held = new Set(body.sources.map((source) => `${source.type}:${source.id}`));

  const joined = next.sources.filter((source) => !held.has(`${source.type}:${source.id}`));

  return joined.length === 0 ? Promise.resolve('owner') : readSourcesProvenance(tx, parts, joined);
}

function readLabelsProvenance(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  change: NextVersion,
  maker: VersionWriter,
): Promise<Provenance> {
  const next = change.next;
  const body = change.found.item.body;
  const before = change.found.facts.labels_provenance;

  if (maker.byOwner) {
    const labels = change.setsLabels === true ? 'owner' : before;

    return Promise.resolve(labels);
  }

  const hasNewLabels =
    next.gist !== body.gist ||
    next.topic !== body.topic ||
    next.triggers.join('\n') !== body.triggers.join('\n');

  return before === 'untrusted' || !hasNewLabels
    ? Promise.resolve(before)
    : readProvenance(tx, parts, maker, next.sources);
}

export function toWriter(facts: FactsTable): VersionWriter {
  return { byOwner: facts.is_by_owner === 1, threadID: facts.thread_id, model: facts.model };
}

// The version that last changed the text or the end time, or that made the fact stop being the owner's,
// once next follows the item's version.
export function pickWordsVersion(
  found: FoundItem,
  next: StoredBody,
  nextProvenance: Provenance,
): number {
  const body = found.item.body;
  const stopsBeingOwn = found.facts.provenance === 'owner' && nextProvenance === 'untrusted';

  return next.text === body.text && next.untilMs === body.untilMs && !stopsBeingOwn
    ? found.facts.words_version
    : found.item.version + 1;
}
