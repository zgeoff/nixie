import { readRecords } from '@heynixie/log/records';
import type { CallsContext } from '../types';
import { readCall } from '../utils/read-call';

export async function readSpeechContext(context: CallsContext, callID: string) {
  const call = await readCall(context.log.writer.db, callID);

  if (!call) {
    return [];
  }

  const recent = await readRecords(context.log, {
    thread: call.taskID,
    kinds: ['owner_message', 'call.spoke', 'task_message', 'tool_result', 'action.outcome'],
    order: 'newest',
    afterSequence: 0,
    limit: 40,
  });

  const lines: string[] = [];
  let remaining = 24_000;

  for (const entry of recent) {
    const record = entry.record;

    if (record.erasable.status === 'unreadable' || record.payload['playbackUnknown'] === true) {
      continue;
    }

    const fields: Record<string, unknown> =
      record.erasable.status === 'readable' ? record.erasable.fields : {};

    const text =
      record.kind === 'action.outcome'
        ? { id: record.payload['actionID'], status: record.payload['status'] }
        : (fields['body'] ?? fields['text'] ?? fields['result']);

    if (text === undefined || text === null || text === '') {
      continue;
    }

    const line = JSON.stringify({ source: record.kind, text });

    if (line.length > remaining) {
      continue;
    }

    if (record.sequence === context.runtime.briefs.get(callID)) {
      context.runtime.briefs.delete(callID);
    }

    lines.push(line);

    remaining -= line.length;
  }

  return lines.toReversed();
}
