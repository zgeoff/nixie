import { collectMarkedValues } from '@heynixie/kernel';
import type { FileRefusal, GivenFiles } from '@heynixie/threads';

// What becomes of the files that a message names in a nixie that keeps none: the first one keeps the
// message from going, and a message with no file goes.
export function refuseFiles(request: Pick<GivenFiles, 'schema' | 'value'>): FileRefusal | null {
  const [fileID] = collectMarkedValues(request.schema, request.value).flatMap((marked) =>
    marked.mark.kind === 'file' && marked.isSure && typeof marked.value === 'string'
      ? [marked.value]
      : [],
  );

  return fileID === undefined ? null : { kind: 'no-file', fileID };
}
