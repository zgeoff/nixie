import type { StoryPart } from './types.ts';

// One turn of the conversation that uses a tool and answers.
export const AGENT_STORY: StoryPart = {
  feature: 'agent',
  write: async (nixie) => {
    await nixie.act('conversation.post', { text: 'Is it time to water the beans?' });

    nixie.queueAnswers(
      { toolUses: [{ name: 'time_now', input: {} }] },
      { text: 'Yes, water them now.' },
    );

    await nixie.runWorker('threads.conversation-1');
  },
  reads: [{ operation: 'agent.transcript', input: { threadID: 'conversation' } }],
  dataKeys: [
    // What a tool takes, and what the model gave it, are the tool's own.
    'payload.tools.inputSchema.**',
    'payload.message.content.input.**',
    'payload.input.**',
  ],
};
