import { PERSONA_NAME } from '../constants.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';

export function pickPromptName(body: PromptBody): string {
  return body.kind === 'persona' ? (body.field ?? PERSONA_NAME) : body.prompt;
}
