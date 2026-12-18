import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from './start-assistant-test-host.ts';

interface TurnLimit {
  readonly turns: number;
}

// The distribution on a scripted model, with what a test of its turns asks of it.
export async function startScriptedAssistant(replies: readonly ScriptedReply[]) {
  const testHost = await startAssistantTestHost(replies);

  const you = testHost.nixie.you;

  return {
    requests: testHost.scripted.requests,
    post: (text: string) => you.act('conversation.post', { text }),
    forget: async (text: string) => {
      const read = await you.act('conversation.read', {});

      invariant(read.kind === 'done', 'the conversation read');

      const found = read.value.find(
        (message) => message.state === 'present' && message.text === text,
      );

      invariant(found !== undefined, `the conversation holds ${text}`);

      return you.act('conversation.forget', { messageID: found.messageID });
    },
    startTask: async (brief: string, limits?: TurnLimit) => {
      const started = await you.act('tasks.start', {
        name: 'Beans',
        brief,
        tools: ['time_now'],
        ...(limits === undefined ? {} : { limits }),
      });

      invariant(started.kind === 'done', `the start ended ${started.kind}`);

      return started.value.taskID;
    },
    readTaskStates: async () => {
      const listed = await you.act('tasks.list', { include: 'all' });

      return listed.kind === 'done' ? listed.value.tasks.map((task) => task.state) : [];
    },
    readTexts: async () => {
      const read = await you.act('conversation.read', {});

      return read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];
    },
    readHolds: async () => {
      const read = await you.act('kernel.status', {});

      return read.kind === 'done' ? read.value.holds.map((hold) => hold.reason) : [];
    },
    readTranscript: async (threadID: string) => {
      const entries = await you.act('agent.transcript', { threadID });

      return entries.kind === 'done' ? entries.value.map((entry) => entry.kind) : [];
    },
    readRequestTexts: (index: number) => collectTexts(testHost.scripted.requests[index]),
    you,
  };
}

function collectTexts(request: ModelRequest | undefined): readonly string[] {
  return (request?.messages ?? []).flatMap((message) =>
    message.role === 'assistant' ? [] : [message.text],
  );
}
