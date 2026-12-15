import type { LogRecord } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec, transcriptOpenedFieldsSchema } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { OpeningDefinitions } from './build-transcript-opened';
import { collectCallableTools } from './collect-callable-tools';

// The prompt describes the tools from the same opening. Changes to either wait for the next turn.
export function pickCompactionOpening(transcript: readonly LogRecord[]): OpeningDefinitions {
  const opening = transcript.find((record) => record.kind === modelTranscriptOpenedCodec.kind);

  invariant(
    opening?.erasable.status === 'readable',
    'a compaction sums up a transcript whose opening is readable',
  );

  const fields = transcriptOpenedFieldsSchema.parse(opening.erasable.fields);
  const callable = collectCallableTools(transcript);

  const tools = fields.tools.map((tool) => {
    if (tool.isDeferred !== true || !callable.includes(tool.name)) {
      return tool;
    }

    const { isDeferred: _, ...declared } = tool;

    return declared;
  });

  return { system: fields.system, tools };
}
