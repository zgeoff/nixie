import { foldCatalog } from '../../surfaces/list/fold-catalog.ts';
import type { ModelMessage } from '../../types.ts';
import { LOOP_KINDS, PICTURE_TYPES } from '../constants.ts';
import { toBlockID } from '../render/to-block-id.ts';
import type { RequestFiles } from '../render/types.ts';
import type { KeptFiles, LoopRecord } from '../state/types.ts';
import { buildModelRequest } from '../turn/build-model-request.ts';
import { findOpened } from '../turn/find-opened.ts';
import { pickDefinitions } from '../turn/pick-definitions.ts';
import { pickRequestRecords } from '../turn/pick-request-records.ts';
import { pickWords } from '../turn/pick-words.ts';
import type { OpenedPayloads } from '../turn/types.ts';
import { buildRecordedFiles } from './build-recorded-files.ts';
import { fillMissingWords } from './fill-missing-words.ts';
import type { ReconstructionRecords } from './pick-reconstruction-records.ts';
import { renderRequestText } from './render-request-text.ts';
import type { Reconstruction, RecordedRequest, RequestStartedRecord } from './types.ts';

export interface ReconstructionFacts {
  readonly request: RecordedRequest;
  readonly picked: ReconstructionRecords;
  readonly payloads: OpenedPayloads;

  // null when the request's start recorded none.
  readonly ownerName: string | null;

  // The version of nixie that renders it now.
  readonly version: string;
}

const UNKNOWN_NAME = '[name not recorded]';
const UNSAVED_INSTRUCTION = '[The summary instruction that ended this request was not saved.]';

// The request as nixie's records give it, with the parts they can't give named, or null when the
// opening that held its prompt and tools is gone.
export function buildReconstruction(facts: ReconstructionFacts): Reconstruction | null {
  const started = facts.request.started;
  const records = facts.picked.records;
  const opening = findOpened(records);
  const definitions = opening && pickDefinitions(facts.payloads.get(opening.eventID));
  const expected = started.selection?.openingID ?? opening?.eventID;

  if (opening === undefined || !definitions || opening.eventID !== expected) {
    return null;
  }

  const used = [...pickRequestRecords(records).shown, ...facts.picked.recent];
  const filled = fillMissingWords(used, new Set(facts.picked.recent), facts.payloads);
  const kept = used.flatMap((record) => collectKeptFiles(record, facts.payloads));
  const named = kept.flatMap((entry) => [...(entry.files ?? []), ...(entry.pictures ?? [])]);
  const shown = buildRecordedFiles(started.selection, records, named);

  const request = buildModelRequest(records, filled.payloads, {
    threadID: facts.request.threadID,

    // Only the recent messages that the request kept have words, so no budget has to cut any.
    settings: { recentTokens: Number.MAX_SAFE_INTEGER },
    ownerName: facts.ownerName ?? UNKNOWN_NAME,
    system: definitions.system,
    tools: definitions.tools.map((tool) => foldCatalog(tool)),
    zone: opening.zone,
    ...shown,
  });

  const instruction: readonly ModelMessage[] =
    started.purpose === 'compaction' ? [{ role: 'user', text: UNSAVED_INSTRUCTION }] : [];

  return {
    body: renderRequestText(
      { ...request, messages: [...request.messages, ...instruction] },
      collectPictureIDs(started),
    ),
    gaps: collectGaps(facts, {
      isMissing: filled.isMissing,
      hasFiles: named.length > 0,
      hasFileNames: kept.some((entry) => hasUnsavedName(entry, shown.files)),
    }),
  };
}

function collectKeptFiles(record: LoopRecord, payloads: OpenedPayloads): readonly KeptFiles[] {
  if (record.kind === 'renewed') {
    return pickWords(LOOP_KINDS.renewed, payloads.get(record.eventID))?.messages ?? [];
  }

  return (record.kind === 'input' && !record.wake) || record.kind === 'tool-use-ended'
    ? [record]
    : [];
}

// The IDs that the carried pictures' markers have in the text.
function collectPictureIDs(started: RequestStartedRecord): readonly string[] {
  return (started.selection?.pictures ?? []).map((place) => {
    const [eventID = '', list, index] = place.split('/');
    const prefix = list === 'pictures' ? 't' : '';

    return `${toBlockID(eventID)}-${prefix}${String(Number(index) + 1)}`;
  });
}

interface Found {
  readonly isMissing: boolean;
  readonly hasFiles: boolean;

  // The request named a file whose name no record holds.
  readonly hasFileNames: boolean;
}

function collectGaps(facts: ReconstructionFacts, found: Found): readonly string[] {
  const started = facts.request.started;

  const gaps: readonly (readonly [string, boolean])[] = [
    ['provider formatting unknown', true],
    ['attachments not included', found.hasFiles],
    ['file names not recorded', found.hasFileNames],
    [
      'left-out pictures and unreadable files unknown',
      found.hasFiles && started.selection?.files === undefined,
    ],
    ['forgotten or unreadable content', found.isMissing],
    [
      'live tool result bodies were not recorded',
      (started.selection?.liveResults?.length ?? 0) > 0,
    ],
    ['summary instruction not saved', started.purpose === 'compaction'],
    [
      'Messages and results omitted because the original selection was not recorded',
      started.selection === undefined,
    ],
    ['wording may differ', started.selection?.version !== facts.version],
  ];

  return gaps.flatMap(([gap, isThere]) => (isThere ? [gap] : []));
}

// A picture's marker never holds its name, and neither does that of a file the request couldn't read.
function hasUnsavedName(kept: KeptFiles, shown: RequestFiles | undefined): boolean {
  return (kept.files ?? []).some(
    (file) =>
      !(file.mediaType !== undefined && PICTURE_TYPES.has(file.mediaType)) &&
      (shown?.facts.get(file.fileID)?.name ?? null) !== null,
  );
}
