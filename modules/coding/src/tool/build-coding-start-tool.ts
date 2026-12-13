import type { JSONObject } from '@heynixie/log/records';
import { buildRunnerStartTool } from '@heynixie/tasks/runner';
import type { TaskMessaging, TaskStartBounds } from '@heynixie/tasks/task';
import type { DestinationResolution, ToolDefinition } from '@heynixie/tools/definition';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import { z } from 'zod';
import { codingToolNames } from '../connector/coding-tool-names';
import { readSessionByShortID } from '../session/read-session-by-short-id';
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
      'session, or joins a running session. You get the task ID or, while approval is ' +
      'pending, the proposal ID. Use it when ' +
      '{{ owner.name }} wants code written or changed in a repository. Give repo for a new ' +
      'session, or session to join one that coding.list_sessions found. Follow the session with ' +
      'coding.read, steer it with coding.steer, and the events in wake come to you as it works.',
    runner: adapter.id,
    relatedMemory: start.relatedMemory,
    resolveDestinations: (input) => resolveStartDestinations(context, adapter, input),
  });
}

const repoSchema = z.object({ url: z.string() });

// A start reaches the host of its repository, and a join reaches its session, named as
// '<adapter ID>:<session ID>' as the session's other calls are.
async function resolveStartDestinations(
  context: CodingToolContext,
  adapter: CodingAdapter,
  input: JSONObject,
): Promise<DestinationResolution> {
  const repo = repoSchema.safeParse(input['repo']);
  const session = input['session'];

  if (typeof session === 'string') {
    const sessionID = await readSessionByShortID(context.tasks.log, adapter.id, session);

    return {
      status: 'ok',
      destinations: [{ value: `${adapter.id}:${sessionID ?? session}` }],
    };
  }

  return {
    status: 'ok',
    destinations: repo.success ? [{ value: pickRepoHost(repo.data.url) }] : [],
  };
}

const scpPattern = /^(?:[^@/\s]+@)?(?<host>[^:/\s]+):/u;

// The host of a Git remote, from a URL or from the SSH form `[user@]host:path`. A remote with no
// host stays as it is, so no rule that names a host covers it.
function pickRepoHost(url: string): string {
  const trimmed = url.trim();
  const scp = scpPattern.exec(trimmed)?.groups?.['host'];

  if (!trimmed.includes('://') && scp !== undefined) {
    return scp.toLowerCase();
  }

  const host = URL.canParse(trimmed) ? new URL(trimmed).hostname.toLowerCase() : '';

  return host === '' ? trimmed : host;
}
