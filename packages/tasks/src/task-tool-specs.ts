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
  {
    name: 'tasks_schedule',
    operation: 'tasks.schedule',
    description:
      'Schedules a task to start later, once or on a repeat, and returns its job ID and the ' +
      'time of its first run. Each run starts a task from the same name, brief and tools, and ' +
      'its report comes back to you as tasks_start reports do. A run that comes while the last ' +
      'run still works is skipped. Set at for one time, or schedule to repeat. Scheduling the ' +
      'same name and brief again returns the job already scheduled. To see jobs, use tasks_jobs.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'A short label, up to 120 characters.' },
        brief: {
          type: 'string',
          description: 'Everything each run needs to do the work, since it sees nothing else.',
        },
        tools: {
          type: 'array',
          items: { type: 'string' },
          description: 'The tools each run may use, by name, as tasks_start takes them.',
        },
        at: {
          type: 'string',
          description: 'One time, as an ISO 8601 date and time with its offset.',
        },
        schedule: {
          type: 'object',
          description:
            'A repeat, such as { "repeat": { "frequency": "daily", "at": ["09:00"] } }. ' +
            'frequency is minutely, hourly, daily, weekly, monthly or yearly; at lists local ' +
            'times; byDay lists weekdays such as "mon"; interval skips periods. hours limits an ' +
            'hourly repeat to part of the day, such as { "from": "09:00", "until": "17:00" }. ' +
            'zone is an IANA zone, or owner (the default). catchUp is once (the default) or ' +
            'skip, for runs missed while the assistant was off. Runs come at least 5 minutes apart.',
        },
      },
      required: ['name', 'brief'],
    },
  },
  {
    name: 'tasks_jobs',
    operation: 'tasks.jobs',
    description:
      'Lists scheduled jobs with their ID, name, schedule, tools, state, next run time and ' +
      'counts of runs and skips. Set include to all for jobs that have ended too.',
    inputSchema: {
      type: 'object',
      properties: {
        include: {
          type: 'string',
          enum: ['scheduled', 'all'],
          description: 'scheduled (the default) or all.',
        },
      },
    },
  },
  {
    name: 'tasks_unschedule',
    operation: 'tasks.unschedule',
    description:
      'Takes a job off its schedule, so it starts no more runs. A run already working goes on; ' +
      'stop it with tasks_stop.',
    inputSchema: {
      type: 'object',
      properties: {
        jobID: { type: 'string', description: 'The job ID, as tasks_jobs gives it.' },
      },
      required: ['jobID'],
    },
  },
];
