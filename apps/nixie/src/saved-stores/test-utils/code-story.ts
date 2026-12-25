import invariant from 'tiny-invariant';
import { z } from 'zod';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// Programs that print, write a file, read one and print past what a result shows. The user sends a
// file with a caption and without one, the assistant runs a program, and one code run is forgotten.
// Each program holds the story's mark itself, because a word before the first line would break it.
export const CODE_STORY: StoryPart = {
  feature: 'code',
  write: async (nixie) => {
    await writeRun(nixie, { program: `echo ${STORY_MARK} The beans are up` });

    const harvest = await writeFile(nixie, `write out/harvest.csv ${STORY_MARK},4`);

    await writeRun(nixie, {
      program: `cat harvest.csv\n# ${STORY_MARK}`,
      files: [{ path: 'harvest.csv', fileID: harvest }],
    });

    await writeRun(nixie, { program: `fill 40000\n# ${STORY_MARK}` });

    await nixie.act('code.send-file', { fileID: harvest, caption: 'The harvest so far' });
    await nixie.act('code.send-file', { fileID: harvest });

    await writeAsked(nixie);

    const forgotten = await writeRun(nixie, {
      program: `write out/surprise.txt ${STORY_MARK} A trowel`,
    });

    await nixie.act('code.forget', { run: forgotten.run });
  },
  reads: [
    { operation: 'files.list', input: { limit: 20 } },
    { operation: 'threads.read', input: { threadID: 'conversation' } },
  ],
};

const writtenFile = z.object({ fileID: z.string() });
const ranProgram = z.object({ run: z.string(), files: z.array(writtenFile) });

interface RunInput {
  readonly program: string;
  readonly files?: { path: string; fileID: string }[];
}

async function writeRun(nixie: StoryNixie, input: RunInput): Promise<z.infer<typeof ranProgram>> {
  const ran = await nixie.act('code.run', { language: 'bash', ...input });

  return ranProgram.parse(ran);
}

async function writeFile(nixie: StoryNixie, program: string): Promise<string> {
  const ran = await writeRun(nixie, { program });

  const [file] = ran.files;

  invariant(file !== undefined, 'the program wrote a file');

  return file.fileID;
}

// The conversation's own code run, whose cause names its thread.
async function writeAsked(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'Chart the harvest.' });

  nixie.queueAnswers(
    {
      toolUses: [
        {
          name: 'code_run',
          input: { language: 'bash', program: `write out/chart.txt ${STORY_MARK} ####` },
        },
      ],
    },
    { text: 'The chart is done.' },
  );

  await nixie.runWorker('threads.conversation-1');
}
