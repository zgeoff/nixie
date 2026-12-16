import type { ToolSpec } from './types.ts';

// What the model sees of the operations the assistant may call. The distribution lists them among
// the conversation's tools, and never among a task's, so a task starts no task of its own.
export const TASK_TOOL_SPECS: readonly ToolSpec[] = [
  {
    name: 'tasks_start',
    operation: 'tasks.start',
    description:
      'Starts a task that works on its own from your brief, and returns its ID. Its final ' +
      'answer comes back to you as a report from the task, after this turn; a task that ' +
      'finishes with nothing to say sends none. Use it for work that needs its own context ' +
      'or can run in the background, such as research. The task speaks as you, and gets only ' +
      'the tools you name, from those a task may hold. Starting the same name and brief while ' +
      'that task runs returns the running task. To see tasks, use tasks_list.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description:
            'A short label for the task, up to 120 characters, such as "Compare kettles".',
        },
        brief: {
          type: 'string',
          description:
            'Everything the task needs to do the work, since it sees nothing else of the conversation.',
        },
        tools: {
          type: 'array',
          items: { type: 'string' },
          description:
            'The tools the task may use, by name. Leave it out to give it every tool a task may hold. A name a task may not hold refuses the start and lists the ones it may.',
        },
      },
      required: ['name', 'brief'],
    },
  },
  {
    name: 'tasks_list',
    operation: 'tasks.list',
    description:
      'Lists tasks with their ID, name, state, tools and report. Use it before you start a task ' +
      'that may already run, or to read a report again. Set include to all for ended tasks too.',
    inputSchema: {
      type: 'object',
      properties: {
        include: {
          type: 'string',
          enum: ['running', 'all'],
          description: 'running (the default) or all.',
        },
      },
    },
  },
  {
    name: 'tasks_stop',
    operation: 'tasks.stop',
    description:
      'Stops a running task, so it does no more work and sends no report. Use it for a task ' +
      'that is no longer needed. A task that has already ended stays as it is.',
    inputSchema: {
      type: 'object',
      properties: {
        taskID: { type: 'string', description: 'The task ID, as tasks_list gives it.' },
      },
      required: ['taskID'],
    },
  },
];
