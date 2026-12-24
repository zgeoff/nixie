import type { ScriptedBody } from './types.ts';

// Whether nixie asks for the line that says what a long turn is doing. It asks in the middle of a turn,
// so it must never take the reply that the turn waits for.
export function isWorkingLineRequest(body: ScriptedBody): boolean {
  return JSON.stringify(body.system ?? '').includes('status phrase for a spinner');
}
