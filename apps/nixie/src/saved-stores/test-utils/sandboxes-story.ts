import { STORY_MARK } from './constants.ts';
import type { StoryPart } from './types.ts';

const CONVERSATION = 'threads.conversation-1';

// The conversation's sandbox is made, sleeps, wakes, is lost with its host's disk and replaced, and
// goes once the conversation starts fresh. A code run's sandbox goes as the code run ends.
export const SANDBOXES_STORY: StoryPart = {
  feature: 'sandboxes',
  write: async (nixie) => {
    await nixie.act('conversation.post', { text: 'Is the soil warm?' });

    nixie.queueAnswers({ text: 'Not yet.' });

    await nixie.runWorker(CONVERSATION);
    await nixie.act('conversation.post', { text: 'And today?' });

    nixie.queueAnswers({ text: 'It is warm now.' });

    await nixie.runWorker(CONVERSATION);

    nixie.loseSandboxes();

    await nixie.act('conversation.post', { text: 'Then sow the beans.' });

    nixie.queueAnswers({ text: 'They are in.' });

    await nixie.runWorker(CONVERSATION);
    await nixie.act('code.run', { language: 'bash', program: `echo ${STORY_MARK} Sown` });
    await nixie.act('conversation.start-fresh', {});
    await nixie.act('conversation.post', { text: 'Good morning.' });

    nixie.queueAnswers({ text: 'Good morning.' });

    await nixie.runWorker(CONVERSATION);
    await nixie.runWorker('sandboxes.clean-up');
  },

  // No operation shows a sandbox. The check still builds each one's row again from its events.
  reads: [],
};
