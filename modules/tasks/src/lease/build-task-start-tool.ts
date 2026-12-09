import type { ToolDefinition } from '@heynixie/tools/definition';
import type { TaskStartBounds } from '../types';
import { buildRunnerStartTool } from './build-runner-start-tool';
import type { RunnerStartSpec, StartMessaging, StartToolContext } from './types';

// `task.start`, which starts the default runner's task. Every other runner that a model can start
// has a tool of its own, from `buildRunnerStartTool`.
export function buildTaskStartTool(
  context: StartToolContext,
  messaging: StartMessaging,
  bounds: TaskStartBounds,

  // what task.start looks up in memory after it applies, for a starter that reads memory, and the
  // skills each starter holds; without a lookup, the result carries no `related`
  starter: Pick<RunnerStartSpec, 'relatedMemory' | 'readStarterSkills'> = {},
): ToolDefinition {
  const runner = context.runners.defaultRunner.key;

  const tool = buildRunnerStartTool(context, messaging, bounds, {
    name: 'task.start',
    description:
      'Starts a new task that works on its own from a brief, and returns its ID. Its report ' +
      'comes back to you as a task message after this turn. Use it for work that needs its ' +
      'own context, can wait, or lasts beyond this turn, such as research. For a cold read ' +
      'of a skill or a document, set persona to none and leave memory out, so the task ' +
      'reads it with nothing you know. When a task may already cover the work, check ' +
      'task.list and send the work to it with task.message. To run a task on a schedule, ' +
      'or let it write self-notes, use task.define. The task speaks as you, and reads your ' +
      'memory only with memory set to read. It gets only tools you hold, and a memory read ' +
      'tool also needs memory set to read.',
    runner,
    ...starter,
  });

  // a rule matches the default runner's start as `task.start/<runner>`
  return {
    ...tool,
    variants: {
      pick: () => runner,
      declarations: { [runner]: tool.declaration },
    },
  };
}
