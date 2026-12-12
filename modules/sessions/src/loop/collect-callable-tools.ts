import type { LogRecord } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec, transcriptOpenedFieldsSchema } from '@heynixie/models';
import { collectToolLoads } from './collect-tool-loads';

// The tools the model can call at the end of the transcript, by the names it reads: each its
// opening does not defer, and each a result loaded since. None when a forget removed the opening's
// key.
export function collectCallableTools(transcript: readonly LogRecord[]): string[] {
  const opening = transcript.find((record) => record.kind === modelTranscriptOpenedCodec.kind);

  if (opening === undefined || opening.erasable.status !== 'readable') {
    return [];
  }

  const tools = transcriptOpenedFieldsSchema.parse(opening.erasable.fields).tools;
  const loaded = collectToolLoads(transcript, Number.POSITIVE_INFINITY)?.loaded ?? [];

  return tools
    .filter((tool) => tool.isDeferred !== true || loaded.includes(tool.name))
    .map((tool) => tool.name);
}
