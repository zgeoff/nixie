import type { TaskAction } from '../types.ts';

// Why a run goes without something its task was given.
export function renderGoneAction(action: TaskAction): string {
  return action.source === 'server'
    ? `${action.name} is gone: its server no longer lists it`
    : `${action.name} is gone: nixie no longer has it`;
}
