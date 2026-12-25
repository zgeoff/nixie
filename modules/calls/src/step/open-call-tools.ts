import type { ToolStep, ToolSurface } from '@heynixie/agent';
import type { CallParts } from '../types.ts';

// The tools of a call. The agent's fixed list leaves some of them to a search, which a call never has,
// so the list names every tool that the call's capabilities hold.
export function openCallTools(parts: CallParts, step: ToolStep): ToolSurface {
  const whole = parts.options.openTools(step);

  return {
    ...parts.options.openTools(step, { list: 'fixed' }),
    readTools: (asked) => whole.readTools({ ...asked, canLoad: false }),
  };
}
