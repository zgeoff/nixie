import type { MemorySubject } from '@heynixie/memory';
import { match } from 'ts-pattern';
import type {
  Gone,
  ImportedItem,
  ImportedPin,
  ImportedRetire,
  ImportedStateChange,
  ImportedVersion,
  InaccessibleItem,
  Labels,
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
// its number, and v1's item row decides the final state, pin and newest version. A live item whose
// newest version has no text is left out, so no older text stands in for it.
export function collectMemoryPlan(source: V1MemorySource): MemoryPlan {
  const refusals: Refusal[] = [...collectOpenWorkRefusals(source)];
  const items: ImportedItem[] = [];
  const inaccessible: InaccessibleItem[] = [];
  const marks = collectSubjectMarks(source.records);
  const pins = collectPins(source.records);

  for (const item of source.items) {
    const planned = collectItem(item, source, marks.get(item.item_id) ?? [], pins);

    if (planned.kind === 'refused') {
      refusals.push(planned.refusal);
    } else if (planned.kind === 'inaccessible') {
      inaccessible.push(planned.item);
    } else {
      items.push(planned.item);
    }
  }

  return { items, inaccessible, refusals };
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
  | { readonly kind: 'inaccessible'; readonly item: InaccessibleItem }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

interface SubjectMark {
  readonly sequence: number;
  readonly subject: MemorySubject;
}

const ITEM_STATES = new Set(['active', 'retired', 'forgotten', 'forgetting']);

interface HeldWords {
  // the words, or null for ones that no longer open
  readonly text: string | null;
  readonly words: ImportedVersion['words'];
}

function collectItem(
  item: V1ItemRow,
  source: V1MemorySource,
  marks: readonly SubjectMark[],
  pins: ReturnType<typeof collectPins>,
): PlannedItem {
  const isForgotten = item.state === 'forgotten' || item.state === 'forgetting';

  if (!ITEM_STATES.has(item.state)) {
    return refuse(item, `it has the unknown state ${item.state}`);
  }

  const rows = source.versions
    .filter((row) => row.item_id === item.item_id)
    .toSorted((left, right) => left.version - right.version);

  const labels = source.labels
    .filter((row) => row.item_id === item.item_id)
    .toSorted((left, right) => left.sequence - right.sequence);

  const versions: ImportedVersion[] = [];
  const changes: ImportedStateChange[] = [];

  const labelSequences = new Set<number>();

  const labelsGone = {
    removed: new Set<number>(),
    discarded: new Set<number>(),
    lost: new Set<number>(),
  };

  let skippedVersions = 0;

  // the version before, also one that arrives missing
  let last: HeldWords | null = null;

  // v1 showed a quote's record apart from the sources, on the quoting version only. Recall shows only
  // cited events, which an edit keeps, so each version cites every record quoted up to it.
  const quoted = new Set<number>();

  for (const [index, row] of rows.entries()) {
    if (row.version !== index + 1) {
      return refuse(item, `its version rows skip a number before version ${String(row.version)}`);
    }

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

    const isBridge = source.bridges.has(`${item.item_id}/${String(row.version)}`);
    const openText = text?.kind === 'open' ? text.value.text : null;

    // A retirement or a restore never changes the words, so it keeps them even when they are lost.
    const isKept = isBridge || change !== null || (openText !== null && openText === last?.text);
    const kept: HeldWords | null = isKept ? last : null;
    const words = pickWords(row, kept);

    last = { text: openText, words };

    // A purge removed the oldest versions on purpose, so they arrive missing. A later version a
    // purge removed keeps its place, erased.
    if (!isForgotten && text?.kind === 'purged' && versions.length === 0) {
      skippedVersions += 1;
      continue;
    }

    for (const sequence of collectEvidenceSequences(row)) {
      quoted.add(sequence);
    }

    const picked = pickLabels(labels, source.labelValues, nextSequence);

    if (!isForgotten && picked.opened?.kind === 'unreadable') {
      return refuse(
        item,
        `the label revision of version ${String(row.version)} does not open with its key`,
      );
    }

    if (picked.sequence !== null && (isForgotten || picked.opened?.kind === 'open')) {
      labelSequences.add(picked.sequence);
    } else if (picked.sequence !== null) {
      collectLabelGone(labelsGone, picked.sequence, picked.opened);
    }

    const content = pickVersionContent(isForgotten, text, picked.labels);

    versions.push({
      version: row.version,
      sequence: row.sequence,
      atMs: row.recorded_at,
      madeBy: isBridge ? 'system' : pickMaker(row.origin),
      words,
      subject: pickSubject(marks, nextSequence),
      untilMs: row.until,
      citedSequences: [...new Set([...parseVersionSources(row.sources), ...quoted])],
      quotes: isForgotten ? [] : collectQuotes(row, text),
      content,
    });
  }

  const newestRow = rows.at(-1);
  const newest = versions.at(-1);

  if (newestRow === undefined || newest === undefined) {
    return refuse(item, 'none of its versions can be read');
  }

  if (newestRow.version !== item.version) {
    return refuse(
      item,
      `its item row names version ${String(item.version)} but its newest version row is ${String(newestRow.version)}`,
    );
  }

  if (!isForgotten && newest.content.kind === 'gone') {
    return {
      kind: 'inaccessible',
      item: {
        itemID: item.item_id,
        shortID: item.short_id ?? buildV1ShortID(item.item_id),
        version: newest.version,
        gone: newest.content.gone,
        versionRows: rows.length,
        labelRows: labels.length,
      },
    };
  }

  return {
    kind: 'planned',
    item: {
      itemID: item.item_id,
      shortID: item.short_id ?? buildV1ShortID(item.item_id),
      isForgotten,
      versions,
      retired: item.state === 'retired' ? pickRetire(changes, newestRow) : null,
      pinned:
        !isForgotten && item.is_pinned === 1
          ? pickPin(pins.get(item.item_id) ?? [], newestRow)
          : null,
      skippedVersions,
      labelSequences: [...labelSequences],
      labelsGone: {
        removed: [...labelsGone.removed],
        discarded: [...labelsGone.discarded],
        lost: [...labelsGone.lost],
      },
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
  const base = { sequence: row.sequence, atMs: row.recorded_at, isByOwner: row.origin === 'owner' };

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

// v1 gives a version of its own to a retirement, to a purge and to other changes that leave the words
// alone, so those keep who wrote them. A v1 source says whose words they are, and its origin who wrote
// them.
function pickWords(row: V1VersionRow, kept: HeldWords | null): ImportedVersion['words'] {
  const isOwn = row.source === 'owner';

  // v1 calls each retirement by its clock the user's, so a later row can only take the claim away.
  return kept === null
    ? { isByOwner: row.origin === 'owner', isOwn, model: row.model }
    : { ...kept.words, isOwn: isOwn && kept.words.isOwn };
}

// The records a version quoted, from its plain evidence columns, whether or not the quote opens.
function collectEvidenceSequences(row: V1VersionRow): number[] {
  return [parseQuoteEvidence(row.evidence), parseQuoteEvidence(row.intent_evidence)].flatMap(
    (evidence) => (evidence === null ? [] : [evidence.recordSequence]),
  );
}

const emptyLabels: Labels = { gist: '', topic: '', triggers: [] };

interface PickedLabels {
  readonly labels: Labels;

  // the label revision the labels came from and what it opened to, or null when there was none
  readonly sequence: number | null;
  readonly opened: Opened<Labels> | null;
}

function pickLabels(
  rows: readonly V1LabelRow[],
  values: ReadonlyMap<number, Opened<Labels>>,
  beforeSequence: number,
): PickedLabels {
  const row = rows.findLast((label) => label.sequence < beforeSequence);

  if (row === undefined) {
    return { labels: emptyLabels, sequence: null, opened: null };
  }

  const opened = values.get(row.sequence) ?? { kind: 'unreadable' };

  return {
    labels: opened.kind === 'open' ? opened.value : emptyLabels,
    sequence: row.sequence,
    opened,
  };
}

interface LabelSets {
  readonly removed: Set<number>;
  readonly discarded: Set<number>;
  readonly lost: Set<number>;
}

function collectLabelGone(sets: LabelSets, sequence: number, opened: Opened<Labels> | null): void {
  if (opened?.kind === 'discarded') {
    sets.discarded.add(sequence);
  } else if (opened?.kind === 'lost') {
    sets.lost.add(sequence);
  } else {
    sets.removed.add(sequence);
  }
}

function pickVersionContent(
  isForgotten: boolean,
  text: Opened<VersionText> | undefined,
  labels: Labels,
): ImportedVersion['content'] {
  if (isForgotten) {
    return { kind: 'gone', gone: 'forgotten' };
  }

  return text?.kind === 'open'
    ? { kind: 'present', text: text.value.text, ...labels }
    : { kind: 'gone', gone: pickGone(text) };
}

function pickGone(text: Opened<VersionText> | undefined): Gone {
  if (text?.kind === 'discarded' || text?.kind === 'purged') {
    return text.kind;
  }

  return text?.kind === 'lost' ? 'lost' : 'forgotten';
}

function pickMaker(origin: string): ImportedVersion['madeBy'] {
  return match(origin)
    .with('owner', () => 'owner' as const)
    .with('lapse', () => 'system' as const)
    .otherwise(() => 'assistant' as const);
}

// The subject in effect when the next version began, so a mark written just after its version
// counts for it.
function pickSubject(marks: readonly SubjectMark[], beforeSequence: number): MemorySubject {
  return marks.findLast((mark) => mark.sequence < beforeSequence)?.subject ?? 'owner';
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

// The retire v1's item row ends on: its last retire change, or the newest version when v1 kept
// none. A lapse retire has no person behind it.
function pickRetire(changes: readonly ImportedStateChange[], newest: V1VersionRow): ImportedRetire {
  const last = changes.findLast((change) => change.kind === 'retired');

  return last === undefined
    ? {
        sequence: newest.sequence,
        atMs: newest.recorded_at,
        isByOwner: newest.origin === 'owner',
        isLapse: false,
      }
    : {
        sequence: last.sequence,
        atMs: last.atMs,
        isByOwner: last.isByOwner,
        isLapse: last.isLapse,
      };
}

// The pin v1's item row holds: its last pin record, or the newest version when v1 kept none.
function pickPin(pins: readonly ImportedPin[], newest: V1VersionRow): ImportedPin {
  const last = pins.findLast((pin) => pin.isPinned);

  return last ?? { sequence: newest.sequence, atMs: newest.recorded_at, isPinned: true };
}
