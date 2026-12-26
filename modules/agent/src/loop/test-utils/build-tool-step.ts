import type { UntypedCapability } from '@heynixie/kernel';
import type { ToolStep } from '../../types.ts';

export interface ToolStepParts {
  readonly threadID: string;
  readonly capability: UntypedCapability;

  // Left out, the step never stops.
  readonly stopped?: AbortSignal;
}

// One step of a thread that acts through a capability. It keeps no keys, so each call acts again.
export function buildToolStep(parts: ToolStepParts): ToolStep {
  const stopped = parts.stopped ?? new AbortController().signal;

  return {
    thread: { id: parts.threadID, run: null, openedAtMs: 0 },
    capability: parts.capability,
    stopped,
    act: (_key, operation, input) =>
      parts.capability.actByName(operation, input, { signal: stopped }),
    findAction: () => Promise.resolve(null),
  };
}
