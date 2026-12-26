import type { ImportRecord } from '@heynixie/events/import';
import type { JsonObject } from '@heynixie/kernel';
import type { z } from 'zod';
import { KIND_SUFFIXES, versionsKey } from '../constants.ts';
import { toJsonBody } from '../json/to-json-body.ts';
import { buildVersionsClear } from '../tx/build-versions-clear.ts';
import type { ChangeDraft } from '../tx/types.ts';
import type { ChangeKind, Reference, TableShape, VersionedCore } from '../types.ts';

// Who made a change at the source, and when, under the event ID the source gave it.
export interface ImportedStamp {
  readonly eventID: string;
  readonly atMs: number;
  readonly actorID: string;
}

export interface ImportedVersion<Body> extends ImportedStamp {
  readonly content:
    | { readonly kind: 'present'; readonly body: Body }
    | { readonly kind: 'erased'; readonly erasedAtMs: number | null };
  readonly references?: readonly Reference[];
  readonly clear?: JsonObject;
}

export interface ImportedFlag<Flag extends string> extends ImportedStamp {
  readonly name: Flag;
}

export interface ImportedItem<Body, Flag extends string> {
  readonly itemID: string;
  readonly shortID: string;

  // The first version the source still holds; the source removed the versions before it.
  readonly firstVersion: number;
  readonly versions: readonly [ImportedVersion<Body>, ...ImportedVersion<Body>[]];
  readonly flags: readonly ImportedFlag<Flag>[];
  readonly retired: ImportedStamp | null;
}

export type ImportBuild =
  | { readonly kind: 'records'; readonly records: readonly ImportRecord[] }
  | { readonly kind: 'invalid'; readonly eventID: string; readonly detail: string };

// The event log's import records for one item, keeping the source's item ID, short ID, version
// numbers, times and actors. Feed them to the log's import, which replays an erased version
// through the projection's forget. The feature's check never runs: history already happened.
export function buildImportRecords<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Body,
  Flag extends string,
>(
  type: VersionedCore<Owner, Type, Tables, Body, Flag>,
  item: ImportedItem<Body, Flag>,
): ImportBuild {
  if (!Number.isSafeInteger(item.firstVersion) || item.firstVersion < 1) {
    return {
      kind: 'invalid',
      eventID: item.versions[0].eventID,
      detail: 'an imported item starts at a whole version of 1 or more',
    };
  }

  const spec = type[versionsKey].spec;
  const lastVersion = item.firstVersion + item.versions.length - 1;
  const records: ImportRecord[] = [];

  for (const [index, version] of item.versions.entries()) {
    const sealed = parseImportedContent(spec.body, version.content);

    if (sealed.kind === 'invalid') {
      return { kind: 'invalid', eventID: version.eventID, detail: sealed.detail };
    }

    const change: ChangeKind = index === 0 ? 'write' : 'edit';

    records.push({
      ...buildRecordEnvelope(type, item, version, {
        change,
        itemID: item.itemID,
        version: item.firstVersion + index,
        body: null,
        flag: null,
        undoes: null,
        references: version.references ?? [],
        clear: version.clear ?? {},
      }),
      ...(index === 0 ? { shortID: item.shortID } : {}),
      content: sealed.content,
    });
  }

  for (const flag of item.flags) {
    records.push({
      ...buildRecordEnvelope(type, item, flag, {
        change: 'flag',
        itemID: item.itemID,
        version: lastVersion,
        body: null,
        flag: { name: flag.name, on: true },
        undoes: null,
        references: [],
        clear: {},
      }),
      content: { kind: 'present', payload: {} },
    });
  }

  if (item.retired !== null) {
    records.push({
      ...buildRecordEnvelope(type, item, item.retired, {
        change: 'retire',
        itemID: item.itemID,
        version: lastVersion,
        body: null,
        flag: null,
        undoes: null,
        references: [],
        clear: {},
      }),
      content: { kind: 'present', payload: {} },
    });
  }

  return { kind: 'records', records };
}

type SealedContent =
  | { readonly kind: 'sealed'; readonly content: ImportRecord['content'] }
  | { readonly kind: 'invalid'; readonly detail: string };

function parseImportedContent<Body>(
  schema: z.ZodType<Body>,
  content: ImportedVersion<Body>['content'],
): SealedContent {
  if (content.kind === 'erased') {
    return { kind: 'sealed', content };
  }

  const parsed = schema.safeParse(content.body);

  if (!parsed.success) {
    return {
      kind: 'invalid',
      detail: `the body does not match its schema: ${parsed.error.message}`,
    };
  }

  return {
    kind: 'sealed',
    content: { kind: 'present', payload: { body: toJsonBody(parsed.data) } },
  };
}

function buildRecordEnvelope<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Body,
  Flag extends string,
>(
  type: VersionedCore<Owner, Type, Tables, Body, Flag>,
  item: ImportedItem<Body, Flag>,
  stamp: ImportedStamp,
  draft: ChangeDraft,
): Omit<ImportRecord, 'content'> {
  const spec = type[versionsKey].spec;

  return {
    eventID: stamp.eventID,
    atMs: stamp.atMs,
    actorID: stamp.actorID,
    kind: `${spec.owner}.${spec.type}-${KIND_SUFFIXES[draft.change]}`,
    subject: { type: type.subjectType, id: item.itemID },
    references: draft.references,
    clear: buildVersionsClear(draft),
  };
}
