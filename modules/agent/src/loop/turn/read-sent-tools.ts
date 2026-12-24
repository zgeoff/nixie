import type { ReadTx } from '@heynixie/kernel';
import type { ToolSpec } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { findOpened } from './find-opened.ts';
import { pickDefinitions } from './pick-definitions.ts';
import { pickNewLoads } from './pick-new-loads.ts';
import { pickWords } from './pick-words.ts';

// The tools in the request that the tool use's answer came from, each in the form the model read. A
// result that came after the request loaded nothing for it. null when the opening's words are gone.
export async function readSentTools(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  toolUseID: string,
): Promise<readonly ToolSpec[] | null> {
  const before = dropOmittedTurns(collectBeforeRequest(records, toolUseID));
  const opened = findOpened(before);

  if (opened === undefined) {
    return null;
  }

  const results = before.filter(
    (record) =>
      record.kind === 'tool-use-ended' && record.seq > opened.seq && record.loads.length > 0,
  );

  const payloads = await tx.readPayloads([
    opened.eventID,
    ...results.map((record) => record.eventID),
  ]);

  const definitions = pickDefinitions(payloads.get(opened.eventID));

  if (definitions === null) {
    return null;
  }

  const loads = results.flatMap(
    (record) => pickWords(LOOP_KINDS.toolUseEnded, payloads.get(record.eventID))?.loads ?? [],
  );

  const held = new Set(definitions.tools.map((tool) => tool.name));

  return [...definitions.tools, ...pickNewLoads(loads, held)];
}

function collectBeforeRequest(
  records: readonly LoopRecord[],
  toolUseID: string,
): readonly LoopRecord[] {
  const answer = records.findLast(
    (record) => record.kind === 'message' && record.toolUses.some((ref) => ref.id === toolUseID),
  );

  const index = records.findLastIndex(
    (record) =>
      record.kind === 'request-started' &&
      answer?.kind === 'message' &&
      record.requestID === answer.requestID,
  );

  return records.slice(0, Math.max(index, 0));
}
