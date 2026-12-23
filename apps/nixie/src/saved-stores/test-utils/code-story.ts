import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';

// Programs that print, write a file, read one and print past what a result shows. The user sends a
// file with a caption and without one, the assistant runs a program, and one code run is forgotten.
export const CODE_STORY: StoryPart = {
  feature: 'code',
  write: async (nixie) => {
    await writeRun(nixie, { program: 'echo The beans are up' });

    const harvest = await writeFile(nixie, 'write out/harvest.csv parsnip,4');

    await writeRun(nixie, {
      program: 'cat harvest.csv',
      files: [{ path: 'harvest.csv', file: harvest }],
    });

    await writeRun(nixie, { program: 'fill 40000' });

    await nixie.act('code.send-file', { file: harvest, caption: 'The harvest so far' });
    await nixie.act('code.send-file', { file: harvest });

    await writeAsked(nixie);

    const forgotten = await writeRun(nixie, { program: 'write out/surprise.txt a trowel' });

    await nixie.act('code.forget', { run: forgotten.run });
  },
  reads: [
    { operation: 'files.list', input: { limit: 20 } },
    { operation: 'threads.read', input: { thread: 'conversation', order: 'oldest' } },
  ],
};

const ranProgram = z.object({ run: z.string(), files: z.array(z.string()) });

interface RunInput {
  readonly program: string;
  readonly files?: { path: string; file: string }[];
}

async function writeRun(nixie: StoryNixie, input: RunInput): Promise<z.infer<typeof ranProgram>> {
  const ran = await nixie.act('code.run', { language: 'bash', ...input });

  return ranProgram.parse(ran);
}

async function writeFile(nixie: StoryNixie, program: string): Promise<string> {
  const ran = await writeRun(nixie, { program });

  const [file] = ran.files;

  invariant(file !== undefined, 'the program wrote a file');

  return file;
}

// The conversation's own code run, whose cause names its thread.
async function writeAsked(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'Chart the harvest.' });

  nixie.queueAnswers(
    {
      toolUses: [
        { name: 'code_run', input: { language: 'bash', program: 'write out/chart.txt ####' } },
      ],
    },
    { text: 'The chart is done.' },
  );

  await nixie.runWorker('threads.conversation-1');
}
