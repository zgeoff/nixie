import { INSTRUCTIONS_NAME, PERSONA_NAME } from '../constants.ts';

export function isAgentPrompt(
  prompt: string,
): prompt is typeof PERSONA_NAME | typeof INSTRUCTIONS_NAME {
  return prompt === PERSONA_NAME || prompt === INSTRUCTIONS_NAME;
}
