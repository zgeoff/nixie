import type { LogRecord } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec, transcriptOpenedFieldsSchema } from '@heynixie/models';
import type { ToolDeclaration } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { collectCallableTools } from './collect-callable-tools';

// The superseded opening's tools, in order, with no deferred flag on each tool that transcript could
// call, so the model never searches twice. A tool the registry gained since stays out, so the tools
// hash, which leaves the flag out, holds.
export function pickOpeningTools(transcript: readonly LogRecord[]): ToolDeclaration[] {
  const opening = transcript.find((record) => record.kind === modelTranscriptOpenedCodec.kind);

  invariant(
    opening?.erasable.status === 'readable',
    'a compaction sums up a transcript whose opening is readable',
  );

  const tools = transcriptOpenedFieldsSchema.parse(opening.erasable.fields).tools;
  const callable = collectCallableTools(transcript);

  return tools.map((tool) => {
    if (tool.isDeferred !== true || !callable.includes(tool.name)) {
      return tool;
    }

    const { isDeferred: _, ...declared } = tool;

    return declared;
  });
}
