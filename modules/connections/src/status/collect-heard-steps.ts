import type { StatusStep } from './collect-status-events';
import { isBreakEnd } from './is-break-end';

// The steps that the model hears of. A connection that the user turned off refuses every call, so
// the steps it takes while off say nothing, and a renewal of consent among them does not return it.
// The break that still stands when the user turns it on comes then, at the time of the turn on.
export function collectHeardSteps(steps: readonly StatusStep[]): StatusStep[] {
  // for each connection that is off, the break that stands now, or null when none does
  const off = new Map<string, StatusStep | null>();

  const heard: StatusStep[] = [];

  for (const step of steps) {
    const kind = step.step.kind;

    if (kind === 'turned_on') {
      const standing = off.get(step.connection) ?? null;

      off.delete(step.connection);
      heard.push(step);

      if (standing !== null) {
        heard.push({ ...standing, sequence: step.sequence, atMs: step.atMs });
      }

      continue;
    }

    if (off.has(step.connection)) {
      off.set(step.connection, pickStandingBreak(step, off.get(step.connection) ?? null));
      continue;
    }

    if (kind === 'disconnected') {
      off.set(step.connection, null);
    }

    heard.push(step);
  }

  return heard;
}

function pickStandingBreak(step: StatusStep, standing: StatusStep | null): StatusStep | null {
  if (isBreakEnd(step)) {
    return null;
  }

  return step.step.kind === 'lasted' ? standing : step;
}
