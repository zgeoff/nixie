import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startAssistantHost } from '../../threads/test-utils/start-assistant-host.ts';
import type { AssistantHostOptions } from '../../threads/test-utils/start-assistant-host.ts';

const CREATED = z.looseObject({ taskID: z.string() });
const text = z.string();
const words = text.nullable();
const time = z.number().nullable();

const taskView = z.looseObject({
  taskID: text,
  waitsFor: z.array(z.object({ kind: text, what: text, sinceMs: time })),
  waitedForBy: z.array(z.object({ taskID: text, name: text })),
  startsWhen: words,
  name: words,
  state: text,
  report: words,
  nextAtMs: time,
  problem: words,
});

const LISTED = z.object({ tasks: z.array(taskView) });
const noticeView = z.looseObject({ changeID: text, kind: text, undo: text });
const NOTICES = z.object({ notices: z.array(noticeView) });

const RUNS = z.object({
  runs: z.array(z.looseObject({ runID: text })),
  passed: z.array(z.looseObject({})),
  cursor: words,
});

// Tasks beside the conversation that starts them, each answered from the script by its own name.
export async function startTaskHost(options: AssistantHostOptions = {}) {
  const host = await startAssistantHost(options);

  const readTasks = async () => {
    const listed = await host.act('tasks.list', { include: 'all' });

    return LISTED.parse(listed).tasks;
  };

  return {
    ...host,

    // Each day at 19:00, an hour after the host starts.
    daily: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['19:00'] } } },
    },

    // Creates a task as the user, and returns its ID.
    createTask: async (input: object) => {
      const created = await host.act('tasks.create', input);

      return CREATED.parse(created).taskID;
    },
    readTasks,

    // What the assistant changed about the tasks on a trigger, the newest first.
    readNotices: async () => {
      const read = await host.act('tasks.notices', {});

      return NOTICES.parse(read).notices;
    },
    readRuns: async (input: object = {}) => {
      const read = await host.act('tasks.runs', input);

      return RUNS.parse(read);
    },

    // Has the conversation call one tool, and answer what comes of it.
    haveAssistantCall: async (name: string, input: ScriptedToolUse['input']) => {
      host.script(
        { toolUses: [{ name, input }], when: isForConversation },
        { text: 'Done.', when: isForConversation },
      );

      await host.post({ text: 'Go on.' });
    },
    readTask: async (taskID: string) => {
      const tasks = await readTasks();

      const task = tasks.find((one) => one.taskID === taskID);

      invariant(task !== undefined, `no task has the ID ${taskID}`);

      return task;
    },

    // Picks a reply of the script for the task of this name alone, or for the conversation.
    isFor: (name: string) => (request: ModelRequest) => isTaskRequest(request, name),
    isForConversation,

    // What each message of the task's newest request says, the oldest first.
    readTaskInputs: (name: string) => {
      const request = host.requests.findLast((one) => isTaskRequest(one, name));

      return (request?.messages ?? []).flatMap((message) =>
        message.role === 'user' ? [message.text] : [],
      );
    },
    countTaskRequests: (name: string) =>
      host.requests.filter((request) => isTaskRequest(request, name)).length,

    // What the conversation's newest request adds.
    readConversationInput: () => {
      const request = host.requests.findLast((one) => isForConversation(one));
      const last = request?.messages.findLast((message) => message.role === 'user');

      return last?.text ?? null;
    },
  };
}

function isForConversation(request: ModelRequest): boolean {
  return !request.system.startsWith('You are the task');
}

function isTaskRequest(request: ModelRequest, name: string): boolean {
  return request.system === `You are the task "${name}".`;
}
