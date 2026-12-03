import { buildRunnerStartTool } from '@heynixie/tasks/runner';
import type { TaskMessaging, TaskStartBounds } from '@heynixie/tasks/task';
import type { ToolDefinition } from '@heynixie/tools/definition';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import { codingToolNames } from '../connector/coding-tool-names';
import type { CodingAdapter, CodingToolContext } from '../types';

// What the conversation holds that `coding.start` shares with `task.start`.
export interface CodingStartParts {
  readonly messaging: Pick<TaskMessaging, 'hopLimit' | 'ownerName'>;
  readonly bounds: TaskStartBounds;
  readonly relatedMemory?: RelatedMemoryLookup | undefined;
}

// `coding.start`: the tool that starts a coding task on a repository, or joins a running session.
// It starts the coding runner's task through the same path as `task.start`, so the task shows in
// the task list and takes the same controls.
export function buildCodingStartTool(
  context: CodingToolContext,
  adapter: CodingAdapter,
  start: CodingStartParts,
): ToolDefinition {
  return buildRunnerStartTool(context.tasks, start.messaging, start.bounds, {
    name: codingToolNames.start,
    description:
      'Starts a coding task, in which a coding agent works on a repository in its own ' +
      'session, or joins a session that already runs, and returns the task ID. Use it when ' +
      '{{ owner.name }} wants code written or changed in a repository. Give repo for a new ' +
      'session, or session to join one that coding.list_sessions found. It waits for ' +
      "{{ owner.name }}'s review unless an allow rule covers it. Follow the session with " +
      'coding.read, steer it with ' +
      'coding.steer, and the events in wake come to you as it works.',
    runner: adapter.id,
    relatedMemory: start.relatedMemory,
  });
}
