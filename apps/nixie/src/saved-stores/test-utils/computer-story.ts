import { STORY_MARK, STORY_SITE } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The conversation opens a page, pictures the screen, writes a file and runs a command. It asks the
// user to take over twice: the user opens the live view, answers one ask and hands back, and the
// assistant takes the other ask back.
export const COMPUTER_STORY: StoryPart = {
  feature: 'computer',
  write: async (nixie) => {
    await writeUse(nixie, [
      { name: 'computer_browser_open', input: { url: STORY_SITE } },
      { name: 'computer_screenshot', input: {} },
      {
        name: 'computer_write_file',
        input: { path: 'orders.txt', text: 'Two trays of seedlings' },
      },
      { name: 'computer_run', input: { command: `cat orders.txt # ${STORY_MARK}` } },
      { name: 'computer_hand_over', input: { reason: 'The order needs your address' } },
    ]);

    const connectionID = await nixie.openLiveView();

    await nixie.runWorker('computer.tell-watching');
    await nixie.act('computer.take-over', { connectionID });
    await nixie.act('computer.hand-back', { connectionID });

    await writeUse(nixie, [
      { name: 'computer_hand_over', input: { reason: 'The order needs a signature' } },
      { name: 'computer_cancel_hand_over', input: {} },
    ]);
  },
  reads: [{ operation: 'computer.read', input: {} }],
};

type ToolUses = readonly { readonly name: string; readonly input: Record<string, string> }[];

// A turn of the conversation that calls the tools one after another.
async function writeUse(nixie: StoryNixie, uses: ToolUses): Promise<void> {
  await nixie.act('conversation.post', { text: 'Order the seedlings.' });

  nixie.queueAnswers(...uses.map((use) => ({ toolUses: [use] })), { text: 'That is done.' });

  await nixie.runWorker('threads.conversation-1');
}
