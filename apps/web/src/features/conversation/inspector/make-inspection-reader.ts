import type { NixieClient } from '@heynixie/contract';
import type { ReadInspectedInput } from './types.ts';

export function makeInspectionReader(
  client: Pick<NixieClient, 'openFile'>,
  read: ReadInspectedInput,
): ReadInspectedInput {
  return async (selection, signal) => {
    const input = await read(selection, signal);

    if (signal.aborted || input === null) {
      return null;
    }

    if (input.source !== 'copy') {
      return input;
    }

    const opened = await client.openFile(input.requestID, { download: 'request-copies', signal });

    if (signal.aborted || opened.kind !== 'opened') {
      return null;
    }

    const bytes = await opened.file.arrayBuffer();

    const body = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

    return signal.aborted ? null : { ...input, body };
  };
}
