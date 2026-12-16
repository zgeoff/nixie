import type { CallCard } from '@heynixie/core';
import { match } from 'ts-pattern';
import { parseCodeRunInput } from '../inputs/parse-code-run-input.ts';
import { parseSendFileInput } from '../inputs/parse-send-file-input.ts';

// A card for a held code call, with the program the owner would let run or the file it would send;
// null for a call no card describes.
export function presentCodeCall(operation: string, input: unknown): CallCard | null {
  return match(operation)
    .returnType<CallCard | null>()
    .with('code.run', () => presentRun(input))
    .with('code.send-file', () => presentSendFile(input))
    .otherwise(() => null);
}

function presentRun(input: unknown): CallCard | null {
  const parsed = parseCodeRunInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const files = parsed.input.files ?? [];

  return {
    sentence: `Run a ${parsed.input.language} program in a sandbox with no network`,
    fields: [
      { label: 'Program', value: parsed.input.program },
      ...(files.length === 0
        ? []
        : [{ label: 'Input files', value: files.map((file) => file.path).join(', ') }]),
    ],
    approveLabel: 'Run program',
    drawnFrom: '',
  };
}

function presentSendFile(input: unknown): CallCard | null {
  const parsed = parseSendFileInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const caption = parsed.input.caption ?? '';

  return {
    sentence: 'Send a file a code run wrote into the conversation',
    fields: [
      { label: 'File', value: parsed.input.file },
      ...(caption.trim() === '' ? [] : [{ label: 'Caption', value: caption }]),
    ],
    approveLabel: 'Send file',
    drawnFrom: '',
  };
}
