import type { SandboxAdapter } from '@heynixie/sandbox';
import type { TaskStartBounds } from '@heynixie/tasks/task';
import type { ToolDefinition, ToolEndpoint } from '@heynixie/tools/definition';
import type { ToolGroupLine } from '@heynixie/tools/groups';
import type { ActionsWithCoding } from '../coding/add-coding-connectors';
import type { WebFetch } from './start-web-fetch';

export interface Tools {
  readonly adapter: SandboxAdapter;
  readonly endpoint: ToolEndpoint;
  readonly webFetch: WebFetch;

  readonly definitions: readonly ToolDefinition[];

  // the bounds of the conversation's task.start, which a task definition meets too
  readonly taskBounds: TaskStartBounds;
  readonly actions: ActionsWithCoding;

  // one line for each group of tools that the conversation loads with a search
  readonly readToolGroups: () => Promise<readonly ToolGroupLine[]>;
}
