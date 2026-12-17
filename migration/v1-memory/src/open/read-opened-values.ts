import { match } from 'ts-pattern';
import { parseQuoteEvidence } from '../plan/parse-quote-evidence.ts';
import type {
  Labels,
  OpenSealed,
  Opened,
  V1MemoryRows,
  V1VersionRow,
  VersionText,
} from '../types.ts';
import { pickValueKey } from './pick-value-key.ts';
import type { ValueKey } from './pick-value-key.ts';

interface OpenedValues {
  readonly texts: ReadonlyMap<string, Opened<VersionText>>;
  readonly labelValues: ReadonlyMap<number, Opened<Labels>>;
}

// Opens each version's text and quotes and each label revision, the way v1 read them, and says
// why a value that does not open is gone, or that its key does not open it.
export async function readOpenedValues(
  rows: V1MemoryRows,
  openSealed: OpenSealed,
): Promise<OpenedValues> {
  const texts = new Map<string, Opened<VersionText>>();
  const labelValues = new Map<number, Opened<Labels>>();

  for (const row of rows.versions) {
    const text = await readVersionText(rows, row, openSealed);

    texts.set(`${row.item_id}/${String(row.version)}`, text);
  }

  for (const row of rows.labels) {
    const key = pickValueKey(rows, {
      value: 'labels',
      itemID: row.item_id,
      sequence: row.sequence,
    });

    const opened = await readSealedJSON(
      openSealed,
      key,
      row.sealed,
      `labels/${row.item_id}/${String(row.revision)}`,
    );

    labelValues.set(row.sequence, pickLabels(opened));
  }

  return { texts, labelValues };
}

async function readVersionText(
  rows: V1MemoryRows,
  row: V1VersionRow & { readonly sealed: string },
  openSealed: OpenSealed,
): Promise<Opened<VersionText>> {
  const key = pickValueKey(rows, {
    value: 'version',
    itemID: row.item_id,
    version: row.version,
    sequence: row.sequence,
  });

  const sealed = await readSealedJSON(
    openSealed,
    key,
    row.sealed,
    `${row.item_id}/${String(row.version)}`,
  );

  const opened = pickVersionText(sealed);

  if (opened.kind !== 'open') {
    return opened;
  }

  const versionKey = rows.keys.find(
    (keyRow) =>
      keyRow.item_id === row.item_id && keyRow.kind === 'version' && keyRow.version === row.version,
  );

  // A version that shares its item's key holds its quotes inside its text, and v1 blanks a quote
  // whose record a forget began on.
  if (versionKey === undefined) {
    return {
      kind: 'open',
      value: {
        text: opened.value.text,
        evidenceQuote: isForgetting(rows, row.evidence) ? null : opened.value.evidenceQuote,
        intentQuote: isForgetting(rows, row.intent_evidence) ? null : opened.value.intentQuote,
      },
    };
  }

  const evidenceQuote = await readKeyedQuote(
    { rows, row, quote: 'evidence', sealed: versionKey.sealed_evidence_quote },
    openSealed,
  );

  const intentQuote = await readKeyedQuote(
    { rows, row, quote: 'intent', sealed: versionKey.sealed_intent_quote },
    openSealed,
  );

  return {
    kind: 'open',
    value: {
      text: opened.value.text,
      evidenceQuote,
      intentQuote,
    },
  };
}

// v1's sealed codec stored base64 of the sealed bytes, and JSON inside.
async function readSealedJSON(
  openSealed: OpenSealed,
  key: ValueKey,
  sealed: string,
  additionalData: string,
): Promise<Opened<unknown>> {
  if (key.kind === 'unresolved') {
    return { kind: 'unreadable' };
  }

  if (key.isRemoved) {
    return { kind: 'purged' };
  }

  const opened = await openSealed(key.keyID, Uint8Array.fromBase64(sealed), additionalData);

  return match(opened)
    .returnType<Opened<unknown>>()
    .with({ kind: 'open' }, (open) => parseSealedJSON(open.bytes))
    .with({ kind: 'missing' }, () => ({ kind: 'forgotten' }))
    .with({ kind: 'discarded' }, () => ({ kind: 'discarded' }))
    .with({ kind: 'lost' }, { kind: 'absent' }, () => ({ kind: 'lost' }))
    .with({ kind: 'unreadable' }, () => ({ kind: 'unreadable' }))
    .exhaustive();
}

function parseSealedJSON(bytes: Uint8Array): Opened<unknown> {
  try {
    return { kind: 'open', value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { kind: 'unreadable' };
  }
}

function pickVersionText(opened: Opened<unknown>): Opened<VersionText> {
  if (opened.kind !== 'open') {
    return opened;
  }

  const value = opened.value;

  if (
    typeof value !== 'object' ||
    value === null ||
    !('text' in value) ||
    !('evidenceQuote' in value) ||
    !('intentQuote' in value) ||
    typeof value.text !== 'string' ||
    (value.evidenceQuote !== null && typeof value.evidenceQuote !== 'string') ||
    (value.intentQuote !== null && typeof value.intentQuote !== 'string')
  ) {
    return { kind: 'unreadable' };
  }

  return {
    kind: 'open',
    value: { text: value.text, evidenceQuote: value.evidenceQuote, intentQuote: value.intentQuote },
  };
}

function isForgetting(rows: V1MemoryRows, column: string | null): boolean {
  const evidence = parseQuoteEvidence(column);

  return evidence !== null && rows.forgettingSequences.has(evidence.recordSequence);
}

interface KeyedQuote {
  readonly rows: V1MemoryRows;
  readonly row: V1VersionRow;
  readonly quote: 'evidence' | 'intent';
  readonly sealed: string | null;
}

// A quote of a version with its own key sits sealed twice: outside under the version's key, inside
// under the quoted record's key, bound to the item, the record and the offsets.
async function readKeyedQuote(keyed: KeyedQuote, openSealed: OpenSealed): Promise<string | null> {
  const column = keyed.quote === 'evidence' ? keyed.row.evidence : keyed.row.intent_evidence;
  const evidence = parseQuoteEvidence(column);

  if (evidence === null || keyed.sealed === null) {
    return null;
  }

  const key = pickValueKey(keyed.rows, {
    value: 'version-quote',
    itemID: keyed.row.item_id,
    version: keyed.row.version,
    recordSequence: evidence.recordSequence,
  });

  if (key.kind !== 'resolved' || key.isRemoved || typeof key.recordKeyID !== 'string') {
    return null;
  }

  const outer = await readSealedJSON(
    openSealed,
    key,
    keyed.sealed,
    `quote-outer/${keyed.row.item_id}/${String(keyed.row.version)}/${keyed.quote}`,
  );

  if (outer.kind !== 'open' || typeof outer.value !== 'string') {
    return null;
  }

  const inner = await readSealedJSON(
    openSealed,
    { kind: 'resolved', keyID: key.recordKeyID, isRemoved: false },
    outer.value,
    `quote-inner/${[keyed.row.item_id, evidence.recordSequence, evidence.start, evidence.end].map(String).join('/')}`,
  );

  return inner.kind === 'open' && typeof inner.value === 'string' ? inner.value : null;
}

function pickLabels(opened: Opened<unknown>): Opened<Labels> {
  if (opened.kind !== 'open') {
    return opened;
  }

  const value = opened.value;

  if (
    typeof value !== 'object' ||
    value === null ||
    !('gist' in value) ||
    !('topic' in value) ||
    !('triggers' in value) ||
    typeof value.gist !== 'string' ||
    typeof value.topic !== 'string' ||
    !Array.isArray(value.triggers) ||
    !value.triggers.every((trigger: unknown) => typeof trigger === 'string')
  ) {
    return { kind: 'unreadable' };
  }

  return {
    kind: 'open',
    value: {
      gist: value.gist,
      topic: value.topic,
      triggers: value.triggers.filter((trigger: unknown) => typeof trigger === 'string'),
    },
  };
}
