import { toThreadRef } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../../loop/test-utils/start-assistant-test-host.ts';

const NOTEBOOK_TOOLS = [
  'notebook.write',
  'notebook.edit',
  'notebook.read',
  'notebook.list',
  'notebook.find',
  'notebook.link',
  'notebook.retire',
  'notebook.forget',
] as const;

interface NoteInput {
  readonly title: string;
  readonly body: string;
  readonly isPrivate?: boolean;
}

// The notebook in the standard distribution, as you and as the assistant in the conversation.
export async function startNotebookTools(replies: readonly ScriptedReply[] = []) {
  const testHost = await startAssistantTestHost(replies);

  const nixie = testHost.nixie;

  const assistant = nixie.host.capability(nixie.actors.assistant, NOTEBOOK_TOOLS, {
    cause: [toThreadRef(CONVERSATION_THREAD_ID)],
  });

  return {
    requests: testHost.scripted.requests,
    reply: testHost.scripted.push,
    you: nixie.you,
    assistant,
    writeAsAssistant: async (input: NoteInput) => {
      const written = await assistant.act('notebook.write', input);

      invariant(written.kind === 'done', `the assistant's write ended ${written.kind}`);

      return written.value;
    },
    writeAsYou: async (input: NoteInput) => {
      const written = await nixie.you.act('notebook.write', input);

      invariant(written.kind === 'done', `your write ended ${written.kind}`);

      return written.value;
    },
    post: async (text: string) => {
      const posted = await nixie.you.act('conversation.post', { text });

      invariant(posted.kind === 'done', `your post ended ${posted.kind}`);
    },
    readTranscriptText: async () => {
      const read = await nixie.you.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });

      invariant(read.kind === 'done', `the transcript read ended ${read.kind}`);

      return JSON.stringify(read.value);
    },
  };
}
