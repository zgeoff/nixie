import type { LogRecord } from '@heynixie/log/records';
import { readThreadNewestFirst } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';

// The lines of small talk that the speech layer said since the call's last hand-off, oldest first,
// for the record of a new hand-off. A line that a forget erased leaves no text.
export async function readSmallTalk(
  context: Pick<TasksContext, 'log'>,
  record: LogRecord,
): Promise<readonly string[]> {
  if (
    record.kind === 'call.closing' &&
    record.thread !== null &&
    record.payload['native'] === true
  ) {
    const transcript: string[] = [];
    let size = 0;

    for await (const entry of readThreadNewestFirst(context, record.thread, [
      'call.spoke',
      'owner_message',
      'tool_result',
    ])) {
      if (entry.sequence >= record.sequence || entry.erasable.status !== 'readable') {
        continue;
      }

      const fields = entry.erasable.fields;

      const text =
        entry.kind === 'tool_result'
          ? JSON.stringify(fields['result'] ?? fields['text'] ?? '')
          : fields['text'];

      if (typeof text !== 'string' || text.length === 0) {
        continue;
      }

      const speaker = entry.kind === 'call.spoke' ? 'Assistant' : 'Caller';
      const label = entry.kind === 'tool_result' ? 'Tool result' : speaker;

      const cut =
        entry.payload['playbackUnknown'] === true ? ' (interrupted, playback unknown)' : '';

      transcript.push(`${label + cut}: ${text.slice(0, 8000)}`);

      size += text.length;

      if (size >= 32_000) {
        break;
      }
    }

    return transcript.toReversed();
  }

  if (record.kind !== 'call.handed_off' || record.thread === null) {
    return [];
  }

  const lines: string[] = [];

  for await (const earlier of readThreadNewestFirst(context, record.thread, [
    'call.spoke',
    'call.handed_off',
  ])) {
    if (earlier.sequence >= record.sequence) {
      continue;
    }

    if (earlier.kind === 'call.handed_off') {
      break;
    }

    const text =
      earlier.erasable.status === 'readable' ? earlier.erasable.fields['text'] : undefined;

    if (typeof text === 'string') {
      lines.push(text);
    }
  }

  return lines.toReversed();
}
