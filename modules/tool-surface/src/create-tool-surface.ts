import type { AgentSurface } from '@heynixie/agent';
import { createFixedTools } from './fixed-list/create-fixed-tools.ts';
import { createStepTools } from './on-demand/create-step-tools.ts';

// The operations a thread may use, each as a tool for its model. The list is read on each call, so an
// operation or a trigger added to a thread's reach appears with no change here.
export function createToolSurface(): AgentSurface {
  return {
    operations: [],
    open: (host) => ({
      forStep: (step, options) =>
        options?.list === 'fixed' ? createFixedTools(host, step) : createStepTools(host, step),
    }),
  };
}
