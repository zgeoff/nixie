import { fileStore } from '@heynixie/files';
import { defineFeature, done, field } from '@heynixie/kernel';
import { oneOffSandbox } from '@heynixie/sandboxes';
import { z } from 'zod';

const input = z.object({ words: z.string() });
const written = z.array(field.file());
const output = z.object({ files: written });

// Runs a program in a sandbox of its own, and keeps what it wrote, as a code run does.
export function buildMill() {
  const kit = defineFeature<object>()({
    name: 'mill',
    subjects: { run: {} },
    migrations: [],
    uses: {
      files: fileStore(),
      runs: oneOffSandbox({
        name: 'run',
        image: 'mill:1',
        limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
      }),
    },
  });

  return kit.feature({
    projections: [
      kit.projection({
        name: 'runs',
        version: '1',
        kinds: ['mill.ran'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'mill.run': kit.operation({
        description: 'Grinds words into a file.',
        input,
        output,
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Run the mill', fields: [] }),
        prepare: async (order, context) => {
          await using sandbox = await kit.uses.runs.open({ signal: context.signal });

          const flour = new TextEncoder().encode(`ground ${order.words}`);

          await sandbox.copyIn([{ path: 'flour.txt', content: flour }]);

          const paths = await sandbox.readFilePaths('.');
          const copied = await sandbox.copyOut(paths);

          return Promise.all(
            copied.map((file) =>
              kit.uses.files.stage(
                { name: file.path, mediaType: 'text/plain', bytes: file.content },
                context,
              ),
            ),
          );
        },
        apply: async (tx, _input, staged) => {
          const run = tx.newSubject('mill.run');

          await tx.append({ kind: 'mill.ran', subject: run });

          const files: string[] = [];

          for (const file of staged) {
            const kept = await kit.uses.files.keep(tx.wired, file, { copies: [run] });

            files.push(kept.id);
          }

          return done({ files });
        },
      }),
    },
  });
}
