import type { SandboxStartInput } from '@heynixie/tasks/runner';
import { planSandboxStart } from '@heynixie/tasks/runner';
import type { TaskStartBounds } from '@heynixie/tasks/task';
import type { CheckTaskStart } from './types';

export interface CheckTaskStartOptions {
  readonly bounds: TaskStartBounds;

  // every registered tool, which the starter of a file definition holds
  readonly toolNames: readonly string[];

  // the tools the conversation holds, which the starter of a definition from chat holds
  readonly conversationTools: readonly string[];
}

// The one check of a start: the sandbox runner's plan plans the input for the starter, with the bounds
// that the conversation's task.start passes.
export function makeCheckTaskStart(options: CheckTaskStartOptions): CheckTaskStart {
  return (input: SandboxStartInput, starter) => {
    const tools = starter === 'file' ? options.toolNames : options.conversationTools;

    // The sandbox runner refuses the grant from a start, because only a definition holds it. A
    // definition may hold it, and it holds every tool that `read` does, so the plan checks it as read.
    const planned = input.memory === 'self_notes' ? { ...input, memory: 'read' as const } : input;

    // A definition names its skills outside its start, so the start that the check plans names none.
    const plan = planSandboxStart(
      planned,
      { tools, memory: 'read', persona: 'default', log: 'conversation', skills: [] },
      options.bounds,
    );

    return plan.status === 'refused'
      ? { status: 'refused', reasons: [plan.sentence] }
      : { status: 'planned' };
  };
}
