import { renderOutsideFields } from '@heynixie/agent';
import type { ModelWords } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { outcomeSchema } from '../outcome/outcome-schema.ts';
import type { ScriptOutcome } from '../types.ts';

const OUTCOME_SCHEMA = z.toJSONSchema(outcomeSchema, { io: 'output', unrepresentable: 'any' });

export interface OutcomeReader {
  readonly words: Pick<ModelWords, 'resolveOutput'>;
  readonly wired: WiredRead;
  readonly threadID: string;
  readonly fence: string;

  // The user's configured name.
  readonly ownerName: string;
}

// How a script stands, as the model reads it in the turn that ran it.
export async function readOutcomeText(
  outcome: ScriptOutcome,
  scriptShortID: string,
  reader: OutcomeReader,
): Promise<string> {
  const shown = await reader.words.resolveOutput(OUTCOME_SCHEMA, outcome, {
    threadID: reader.threadID,
    wired: reader.wired,
  });

  const goesOn = match(outcome.state)
    .with('running', () => [
      `The script ${scriptShortID} still runs. A message comes when it ends, so go on without it.`,
    ])
    .with('waits', () => [
      `The script ${scriptShortID} waits, such as for ${reader.ownerName} to answer. A message comes when it ends, so go on without it, and don't run it again.`,
    ])
    .otherwise(() => []);

  return [...goesOn, renderOutsideFields(shown.value, shown.outside, reader.fence)].join('\n');
}
