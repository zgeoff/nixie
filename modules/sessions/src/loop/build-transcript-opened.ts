import type { RecordInput } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec } from '@heynixie/models';
import type { RuleSource } from '@heynixie/policy/rules';
import type { InputMessage, ToolDeclaration } from '@heynixie/wire/loop';
import { hashText } from './hash-text';
import { hashTools } from './hash-tools';
import { pickOpeningMessages } from './pick-opening-messages';
import type { LoopStep } from './types';

// the system prompt and the tool list that the opening holds as sent
export interface OpeningDefinitions {
  readonly system: string;
  readonly tools: readonly ToolDeclaration[];
}

export interface TranscriptOpening {
  readonly reason:
    | 'first'
    | 'compaction'
    | 'forget'
    | 'age'
    | 'definitions'
    | 'profile'
    | 'overflow';

  // the sequence of the summary record the opening holds, or null for none
  readonly summary: number | null;
  readonly surroundingsVersion: number | string | undefined;
  readonly sources: readonly RuleSource[];
  readonly sent: OpeningDefinitions;
  readonly messages: readonly InputMessage[];
}

// Each opening starts a transcript with a cache key of its own, and its first message ends with the
// names of its deferred tools.
export function buildTranscriptOpened(loop: LoopStep, opening: TranscriptOpening): RecordInput {
  const run = loop.step.run;

  const payload = modelTranscriptOpenedCodec.parse({
    ...run.model,
    reason: opening.reason,
    summary: opening.summary,
    ...(typeof opening.surroundingsVersion === 'number'
      ? { surroundingsVersion: opening.surroundingsVersion }
      : {}),
    cacheKey: crypto.randomUUID(),
    systemHash: hashText(opening.sent.system),
    toolsHash: hashTools(opening.sent.tools),
  });

  return {
    kind: modelTranscriptOpenedCodec.kind,
    definitions: run.context.definitions(),
    payload: modelTranscriptOpenedCodec.encode(payload),
    erasable: {
      ...(opening.sources.length === 0 ? {} : { policySources: [...opening.sources] }),
      system: opening.sent.system,
      tools: opening.sent.tools,
      messages: pickOpeningMessages(opening.messages, opening.sent.tools),
    },
  };
}
