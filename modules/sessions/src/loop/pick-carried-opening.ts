import type { LogRecord } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec, transcriptOpenedFieldsSchema } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { OpeningDefinitions } from './build-transcript-opened';
import { collectCallableTools } from './collect-callable-tools';

// The system prompt and tools that a transcript opened mid-turn carries over from the one it
// replaces, with the tools that the turn loaded callable. The prompt describes the tools from the
// same opening, and changes to either wait for the next turn.
export function pickCarriedOpening(transcript: readonly LogRecord[]): OpeningDefinitions {
  const opening = transcript.find((record) => record.kind === modelTranscriptOpenedCodec.kind);

  invariant(
    opening?.erasable.status === 'readable',
    'a transcript opened mid-turn replaces one whose opening is readable',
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
