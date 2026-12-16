import type { Labels, MemorySubject } from '@heynixie/memory';
import type {
  ImportedItem,
  ImportedPin,
  ImportedStateChange,
  ImportedVersion,
  MemoryPlan,
  Opened,
  Refusal,
  V1ItemRow,
  V1LabelRow,
  V1MemorySource,
  V1VersionRow,
  VersionText,
} from '../types.ts';
import { buildV1ShortID } from './build-v1-short-id.ts';
import { collectPins } from './collect-pins.ts';
import { collectSubjectMarks } from './collect-subject-marks.ts';
import { parseQuoteEvidence } from './parse-quote-evidence.ts';
import { parseVersionSources } from './parse-version-sources.ts';

// Decides what each v1 memory item becomes, or why the import must refuse. Each v1 version keeps
// its number: a retire or a restore arrives as an edit of the same text and the state change. A
// label edit folds into the version it labelled, since v2 keeps labels on the version.
export function collectMemoryPlan(source: V1MemorySource): MemoryPlan {
  const refusals: Refusal[] = [...collectOpenWorkRefusals(source)];
  const items: ImportedItem[] = [];
  const marks = collectSubjectMarks(source.records);
  const pins = collectPins(source.records);

  for (const item of source.items) {
    const planned = collectItem(item, source, marks.get(item.item_id) ?? [], pins);

    if (planned.kind === 'refused') {
      refusals.push(planned.refusal);
    } else {
      items.push(planned.item);
    }
  }

  return { items, refusals };
}

function collectOpenWorkRefusals(source: V1MemorySource): readonly Refusal[] {
  return [
    ...(source.openProposals > 0
      ? [
          {
            code: 'memory-proposal-open',
            detail: `v1 holds ${String(source.openProposals)} memory proposals nobody settled; restore v1, accept or reject each, stop it and import again`,
          },
        ]
      : []),
    ...(source.openPurges > 0
      ? [
          {
            code: 'memory-purge-open',
            detail: `v1 has ${String(source.openPurges)} evidence purges it has not finished; restore v1, let it run until they finish, stop it and import again`,
          },
        ]
      : []),
  ];
}

type PlannedItem =
  | { readonly kind: 'planned'; readonly item: ImportedItem }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

interface SubjectMark {
  readonly sequence: number;
  readonly subject: MemorySubject;
}

function collectItem(
  item: V1ItemRow,
  source: V1MemorySource,
  marks: readonly SubjectMark[],
  pins: ReturnType<typeof collectPins>,
): PlannedItem {
  const isForgotten = item.state === 'forgotten' || item.state === 'forgetting';

  const rows = source.versions
    .filter((row) => row.item_id === item.item_id)
    .toSorted((left, right) => left.version - right.version);

  const labels = source.labels
    .filter((row) => row.item_id === item.item_id)
    .toSorted((left, right) => left.sequence - right.sequence);

  const versions: ImportedVersion[] = [];
  const changes: ImportedStateChange[] = [];

  // v1 showed a quote's record apart from the sources, on the quoting version only. Recall shows only
  // cited events, which an edit keeps, so each version cites every record quoted up to it.
  const quoted = new Set<number>();

  for (const [index, row] of rows.entries()) {
    const nextSequence = rows[index + 1]?.sequence ?? Number.POSITIVE_INFINITY;
    const text = source.texts.get(`${item.item_id}/${String(row.version)}`);

    if (!isForgotten && (text === undefined || text.kind === 'unreadable')) {
      return refuse(item, `version ${String(row.version)} does not open with its key`);
    }

    const change = collectStateChange(row);

    if (change === 'unknown') {
      return refuse(item, `version ${String(row.version)} has the unknown change ${row.change}`);
    }

    if (change !== null) {
      changes.push(change);
    }

    // A purge removed an older version's text on purpose, so that version arrives missing, and only
    // its state change stays.
    if (!isForgotten && text?.kind === 'removed') {
      continue;
    }

    const quotes = isForgotten ? [] : collectQuotes(row, text);

    for (const quote of quotes) {
      quoted.add(quote.sequence);
    }

    versions.push({
      version: row.version,
      sequence: row.sequence,
      atMs: row.recorded_at,
      isByOwner: row.source === 'owner',
      subject: pickSubject(marks, nextSequence),
      untilMs: row.until,
      citedSequences: [...new Set([...parseVersionSources(row.sources), ...quoted])],
      quotes,
      content: isForgotten
        ? null
        : {
            text: text?.kind === 'open' ? text.value.text : '',
            ...pickLabels(labels, source.labelValues, nextSequence),
          },
    });
  }

  if (versions.length === 0) {
    return refuse(item, 'none of its versions can be read');
  }

  return {
    kind: 'planned',
    item: {
      itemID: item.item_id,
      shortID: item.short_id ?? buildV1ShortID(item.item_id),
      isForgotten,
      versions,
      changes: isForgotten ? [] : changes,
      pins: isForgotten ? [] : collectItemPins(pins.get(item.item_id) ?? [], changes),
    },
  };
}

function refuse(item: V1ItemRow, problem: string): PlannedItem {
  return {
    kind: 'refused',
    refusal: {
      code: 'memory-item-unreadable',
      detail: `v1 memory item ${item.item_id}: ${problem}; restore v1, check the item there, stop it and import again`,
    },
  };
}

function collectStateChange(row: V1VersionRow): ImportedStateChange | null | 'unknown' {
  const base = { sequence: row.sequence, atMs: row.recorded_at, isByOwner: row.source === 'owner' };

  if (row.change === 'retired') {
    return { kind: 'retired', ...base, isLapse: row.origin === 'lapse' };
  }

  if (row.change === 'restored') {
    return { kind: 'restored', ...base, isLapse: false };
  }

  return row.change === 'created' || row.change === 'edited' || row.change === 'undone'
    ? null
    : 'unknown';
}

function collectQuotes(row: V1VersionRow, text: Opened<VersionText> | undefined) {
  if (text?.kind !== 'open') {
    return [];
  }

  return [
    { evidence: parseQuoteEvidence(row.evidence), quote: text.value.evidenceQuote },
    { evidence: parseQuoteEvidence(row.intent_evidence), quote: text.value.intentQuote },
  ].flatMap((pair) =>
    pair.evidence === null || pair.quote === null
      ? []
      : [{ sequence: pair.evidence.recordSequence, quote: pair.quote }],
  );
}

// The subject in effect when the next version began, so a mark written just after its version
// counts for it.
function pickSubject(marks: readonly SubjectMark[], beforeSequence: number): MemorySubject {
  return marks.findLast((mark) => mark.sequence < beforeSequence)?.subject ?? 'owner';
}

const emptyLabels: Labels = { gist: '', topic: '', triggers: [] };

function pickLabels(
  rows: readonly V1LabelRow[],
  values: ReadonlyMap<number, Opened<Labels>>,
  beforeSequence: number,
): Labels {
  const row = rows.findLast((label) => label.sequence < beforeSequence);
  const opened = row === undefined ? undefined : values.get(row.sequence);

  return opened?.kind === 'open' ? opened.value : emptyLabels;
}

// v1's retire also unpinned the item, with no record of its own. v2's retire keeps the pin, so a
// retire of a pinned item arrives with an unpin, and a restore after it stays unpinned as in v1.
function collectItemPins(
  pins: readonly ImportedPin[],
  changes: readonly ImportedStateChange[],
): readonly ImportedPin[] {
  const unpins = changes.flatMap((change) => {
    const before = pins.findLast((pin) => pin.sequence < change.sequence);

    return change.kind === 'retired' && before?.isPinned === true
      ? [{ sequence: change.sequence, atMs: change.atMs, isPinned: false }]
      : [];
  });

  return [...pins, ...unpins].toSorted((left, right) => left.sequence - right.sequence);
}
