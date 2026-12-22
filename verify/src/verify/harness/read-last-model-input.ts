import type { ScriptedBody } from './types.ts';

// The last message of the newest model request, as JSON text. It holds what nixie told the model
// last, such as the outcome of a call the user approved.
export function readLastModelInput(requests: readonly ScriptedBody[]): string {
  const messages = requests.at(-1)?.messages ?? [];
  const last = messages.findLast((message) => message.role !== 'system');

  return JSON.stringify(last?.content ?? null);
}

// The system prompt of the newest model request, as JSON text. It holds the skill catalog of a run
// that has skills.
export function readLastSystemPrompt(requests: readonly ScriptedBody[]): string {
  return JSON.stringify(requests.at(-1)?.system ?? null);
}
