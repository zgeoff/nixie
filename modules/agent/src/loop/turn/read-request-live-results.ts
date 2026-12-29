import { toSettledResult } from '@zgeoff/std';
import { renderOutsideText } from '../../words/render/render-outside-text.ts';
import { LOOP_KINDS } from '../constants.ts';
import { parseOpened } from './parse-opened.ts';
import { pickRequestRecords } from './pick-request-records.ts';
import type { Opened, OpenedPayloads, StepRun } from './types.ts';

interface RequestLiveResults {
  readonly payloads: OpenedPayloads;
  readonly delivered: readonly string[];
  readonly skipCopy?: true;
}

export async function readRequestLiveResults(
  run: StepRun,
  stored: OpenedPayloads,
  turnID: string,
): Promise<RequestLiveResults> {
  const reader = run.runtime.liveToolResults;

  if (reader === undefined) {
    return { payloads: stored, delivered: [] };
  }

  const uses = new Map<string, { readonly name: string; readonly key: string }>();
  const live = new Map<string, Opened>();

  const delivered: string[] = [];
  let skipCopy = false;

  for (const record of pickRequestRecords(run.records).shown) {
    if (!('turnID' in record) || record.turnID !== turnID) {
      continue;
    }

    if (
      record.kind === 'message' &&
      parseOpened(LOOP_KINDS.message, stored.get(record.eventID))?.kind === 'present'
    ) {
      for (const use of record.toolUses) {
        uses.set(use.id, { name: use.name, key: `${record.requestID}/${use.id}` });
      }
    }

    if (
      record.kind !== 'tool-use-ended' ||
      record.outcome !== 'done' ||
      record.actionID === undefined
    ) {
      continue;
    }

    const use = uses.get(record.toolUseID);
    const opened = parseOpened(LOOP_KINDS.toolUseEnded, stored.get(record.eventID));

    if (use === undefined || opened?.kind !== 'present') {
      continue;
    }

    const read = await toSettledResult(reader.read(use.name, use.key, record.actionID));

    const current =
      read.status === 'fulfilled'
        ? read.value
        : { text: 'This tool result could not be opened.', isError: true, body: null };

    if (read.status === 'rejected') {
      run.ctx.log('agent.live_tool_result_failed', { actionID: record.actionID }, 'warn');
    }

    if (current === null) {
      continue;
    }

    const text =
      current.body === null
        ? current.text
        : `${current.text}\n\n${renderOutsideText(current.body, reader.newFence())}`;

    live.set(record.eventID, {
      kind: 'present',
      payload: { ...opened.payload, text, isError: current.isError },
    });

    if (current.body !== null) {
      delivered.push(record.eventID);

      skipCopy ||= 'skipCopy' in current && current.skipCopy;
    }
  }

  return {
    payloads: live.size === 0 ? stored : new Map([...stored, ...live]),
    delivered,
    ...(skipCopy ? { skipCopy: true } : {}),
  };
}
