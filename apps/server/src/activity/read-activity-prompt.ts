import type { Log, LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { toolCalledCodec, toolResultCodec } from '@heynixie/tools/records';
import type { ActivityTurn } from './read-activity-turn';

export async function readActivityPrompt(
  log: Log,
  thread: string,
  turn: ActivityTurn,
  scrub: (text: string) => string,
): Promise<string> {
  const calls = await readRecords(log, {
    thread,
    afterSequence: turn.start,
    beforeSequence: turn.latest + 1,
    kinds: ['tool_called'],
    order: 'newest',
    limit: 4,
  });

  const oldest = calls.at(-1);

  if (oldest === undefined) {
    return '';
  }

  const results = await readRecords(log, {
    thread,
    afterSequence: oldest.record.sequence,
    beforeSequence: turn.latest + 1,
    kinds: ['tool_result'],
    order: 'newest',
    limit: 4,
  });

  return buildActivityPrompt(
    calls.map((entry) => entry.record),
    results.map((entry) => entry.record),
    scrub,
  );
}

// Give each call room for both the arguments and the result, even when one page is very long.
export function buildActivityPrompt(
  calls: readonly LogRecord[],
  results: readonly LogRecord[],
  scrub: (text: string) => string,
): string {
  const lines: string[] = [];

  for (const record of calls.slice(0, 4).toReversed()) {
    const call = toolCalledCodec.tryDecodePartial(record.payload);

    if (
      record.erasable.status !== 'readable' ||
      call?.tool === undefined ||
      call.callID === undefined
    ) {
      continue;
    }

    const result = results.find((entry) => {
      const fields = toolResultCodec.tryDecodePartial(entry.payload);

      return fields !== null && fields.callID === call.callID && fields.runID === call.runID;
    });

    const input = record.erasable.fields['input'];
    const output = result?.erasable.status === 'readable' ? result.erasable.fields : undefined;

    const outcome =
      result === undefined ? '' : toolResultCodec.tryDecodePartial(result.payload)?.outcome;

    const args = clipBytes(scrub(`${call.tool} ${stringify(input, scrub)}`), 510);
    const detail = clipBytes(scrub(`${outcome ?? ''} ${stringify(output, scrub)}`), 510);

    lines.push(`${args} ${detail}`.trim());
  }

  return lines.join('\n');
}

function stringify(value: unknown, scrub: (text: string) => string): string {
  // Scrub literal strings before JSON escaping can split a known value.
  return (
    JSON.stringify(value, (_, field: unknown) =>
      typeof field === 'string' ? scrub(field) : field,
    ) ?? ''
  );
}

function clipBytes(text: string, bytes: number): string {
  const buffer = new Uint8Array(bytes);
  const written = new TextEncoder().encodeInto(text, buffer).written;

  return new TextDecoder().decode(buffer.subarray(0, written));
}
