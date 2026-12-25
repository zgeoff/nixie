import { match } from 'ts-pattern';
import { PERSONA_NAME } from '../constants.ts';

// A prompt as a card names it. A name can come from a model, so it stands in quotation marks.
export function describePrompt(prompt: string): string {
  return match(prompt)
    .with(PERSONA_NAME, () => 'the persona')
    .with('session', () => 'the prompt of the conversation')
    .with('task', () => 'the prompt of your tasks')
    .otherwise((name) => `the prompt "${name}"`);
}
