import { defineFeature, done, field, refuse } from '@heynixie/kernel';
import type { Impact } from '@heynixie/kernel';
import { z } from 'zod';
import { createFilesUse } from '../create-files-use.ts';

const WRITES: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

const paintInput = z.object({ subject: z.string() });
const pictured = z.object({ picture: field.file({ isShown: true }) });
const lookInput = z.object({ file: field.file({ types: ['image/*'], maxBytes: 64 }) });
const hung = z.object({ file: field.file({ types: ['image/*'], maxBytes: 64 }) });
const hangInput = z.object({ pictures: z.array(hung) });
const lookOutput = z.object({ name: z.string(), starts: z.string() });
const gone = z.object({ kind: z.literal('gone') });
const parcel = z.object({ staged: z.string() });

export const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface ShedOptions {
  readonly at?: (moment: string) => Promise<void>;
}

// Makes pictures, gets them by post, and looks at any it is handed, as a drawing tool, a web fetch
// and mail would. It names neither threads nor where bytes are stored.
export function createShed(options: ShedOptions = {}) {
  const at = options.at ?? (() => Promise.resolve());

  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { sitting: { shortIDPrefix: 'sit', forget: 'plain' } },
    migrations: [],
    uses: { files: createFilesUse() },
  });

  const files = kit.uses.files;

  const writeOrdered = async (wired: Parameters<typeof files.save>[0], sent: unknown) => {
    const picture = await files.save(wired, parcel.parse(sent), { copies: [] });

    return done({ picture: picture.id });
  };

  const feature = kit.feature({
    projections: [
      kit.projection({
        name: 'sittings',
        version: 1,
        kinds: ['shed.sat'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'shed.paint': kit.operation({
        description: 'Paints a picture.',
        input: paintInput,
        output: pictured,
        impact: () => WRITES,
        describe: () => ({ sentence: 'Paint a picture', fields: [] }),
        prepare: async (input, context) => {
          const staged = await files.stage(
            { name: `${input.subject}.png`, mediaType: 'image/png', bytes: PNG },
            context,
          );

          await at('staged');

          return staged;
        },
        apply: async (tx, _input, staged) => {
          const sitting = tx.newSubject('shed.sitting');

          await tx.append({ kind: 'shed.sat', subject: sitting });

          const picture = await files.save(tx.wired, staged, { copies: [sitting] });

          return done({ picture: picture.id });
        },
      }),
      'shed.order': kit.operation({
        description: 'Gets a picture by post.',
        input: paintInput,
        output: pictured,
        impact: () => ({
          ...WRITES,
          destinations: [{ kind: 'host', id: 'post.test' }],
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Order a picture', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: paintInput,
          retry: { kind: 'repeatable' },
          waitMs: 10_000,
          attempt: async (intent, context) => {
            await at('posted');

            return files.stage(
              { name: `${intent.subject}.png`, mediaType: 'image/png', bytes: PNG },
              context,
            );
          },
          record: (tx, _intent, outcome) =>
            outcome.kind === 'done' ? writeOrdered(tx.wired, outcome.sent) : Promise.resolve(),
        },
      }),

      // Its author says nothing about checking the files.
      'shed.hang': kit.operation({
        description: 'Hangs pictures on the wall.',
        input: hangInput,
        output: z.int(),
        impact: () => WRITES,
        describe: (input) => ({
          sentence: 'Hang pictures',
          fields: input.pictures.map((picture, index) => ({
            label: `Picture ${String(index + 1)}`,
            value: picture.file,
            edit: { path: ['pictures', index, 'file'], kind: 'text' as const },
          })),
        }),
        apply: (_tx, input) => Promise.resolve(done(input.pictures.length)),
      }),
      'shed.look': kit.operation({
        description: 'Looks at a picture.',
        input: lookInput,
        output: lookOutput,
        refusal: gone,
        impact: () => ({ ...WRITES, changesData: false }),
        describe: (input) => ({
          sentence: 'Look at a picture',
          fields: [{ label: 'Picture', file: { type: 'files.file', id: input.file } }],
        }),
        prepare: async (input, context) => {
          const read = await files.readBytes(context, input.file);

          return read.kind === 'read'
            ? { name: read.file.name, starts: read.bytes.subarray(1, 4).toHex() }
            : null;
        },
        apply: (_tx, _input, seen) =>
          seen === null ? refuse({ kind: 'gone' as const }) : done(seen),
      }),
    },
  });

  return {
    feature,
    files,
    forget: kit.port((tx, sittingID: string) => tx.forget({ type: 'shed.sitting', id: sittingID })),
  };
}
