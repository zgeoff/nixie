import { z } from 'zod';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// A script that reads, looks something up and returns, one that throws, and one that the user stops
// while a card waits. The code holds the story's mark itself, because a word before its first line
// would break it.
export const SCRIPTS_STORY: StoryPart = {
  feature: 'scripts',
  write: async (nixie) => {
    await writeScript(
      nixie,
      `const help = await nixie.scripts.help({ area: 'time' });
       await nixie.time.now({});
       try { await nixie.notebook.read({ noteID: '${STORY_MARK}' }); } catch (error) { return error.kind; }
       return help.length > 0;`,
    );

    await writeScript(nixie, `throw new Error('${STORY_MARK} The beans are gone');`);

    await nixie.act('rules.change', {
      kind: 'write',
      body: { name: 'ask before a note', ruling: 'ask', effects: ['notebook.write'] },
    });

    await writeScript(
      nixie,
      `await nixie.notebook.write({ title: '${STORY_MARK} Beans', body: '${STORY_MARK} Sow in May.' });`,
    );

    const scriptID = await readLastScriptID(nixie);

    await nixie.act('scripts.stop', { scriptID });

    nixie.addRead({ operation: 'scripts.result', input: { scriptID } });
  },
  reads: [],
};

// The model's own script, which its turn waits for.
async function writeScript(nixie: StoryNixie, code: string): Promise<void> {
  await nixie.act('conversation.post', { text: 'Look after the beans.' });

  nixie.queueAnswers({ toolUses: [{ name: 'execute', input: { code } }] }, { text: 'I did.' });

  const turn = { isOver: false };

  const runTurn = async (): Promise<void> => {
    try {
      await nixie.runWorker('threads.conversation-1');
    } finally {
      turn.isOver = true;
    }
  };

  const running = runTurn();

  while (!turn.isOver) {
    await nixie.runWorker('threads.scripts-1');
  }

  await running;
}

const source = z.object({ type: z.string(), id: z.string() });
const record = z.object({ sources: z.array(source) });
const activity = z.object({ records: z.array(record) });

async function readLastScriptID(nixie: StoryNixie): Promise<string> {
  const read = await nixie.act('kernel.activity', { newestFirst: true });

  const sources = activity.parse(read).records.flatMap((one) => one.sources);
  const script = sources.find((one) => one.type === 'scripts.script');

  return z.string().parse(script?.id);
}
