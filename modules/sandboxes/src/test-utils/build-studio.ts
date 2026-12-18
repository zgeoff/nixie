import { defineFeature, done, refuse } from '@heynixie/kernel';
import type { Clock, SubjectRef, WiredPort } from '@heynixie/kernel';
import type { Guest } from '@heynixie/sandbox';
import { z } from 'zod';
import { keptSandbox } from '../kept-sandbox.ts';
import type { OpenSandbox } from '../types.ts';

export const DESKTOP = { type: 'studio.desktop', id: 'main' } as const satisfies SubjectRef;
const IDLE_MS = 30 * 60 * 1000;
const WORDS = z.object({ words: z.string() });
const TAKEN = z.object({ kind: z.literal('someone-has-the-desktop') });

export interface StudioOptions {
  readonly image: string;
  readonly clock: Clock;
  readonly at?: (moment: 'carried') => Promise<void>;
}

// What the studio gives another feature that acts on its desktop, such as a till that pays there.
export interface Desktop {
  readonly uses: readonly SubjectRef[];
  readonly write: (path: string, text: string) => Promise<void>;
}

// A desktop that several features act on, as v1's computer is: one feature has its sandbox, keeps
// it awake while it is needed, and holds its actions while a person has it.
export function buildStudio(options: StudioOptions) {
  const desktop = keptSandbox({
    name: 'desktop',
    image: options.image,
    limits: { vcpus: 2, memoryMiB: 1536, diskMiB: 24_576 },
    network: 'public',
    carryOver: async (from, to) => {
      await carryFiles(from, to);

      await options.at?.('carried');
    },
  });

  const kit = defineFeature<object>()({
    name: 'studio',
    subjects: { desktop: { shortIDPrefix: 'd' } },
    migrations: [],
    uses: { desktop },
  });

  // Open from the first use until it has idled, so its windows stay as they were.
  const held: { box: Promise<OpenSandbox> | null; usedAtMs: number; watchers: number } = {
    box: null,
    usedAtMs: 0,
    watchers: 0,
  };

  const readBox = async (): Promise<OpenSandbox> => {
    held.usedAtMs = options.clock.now();
    held.box ??= desktop.open('main');

    try {
      return await held.box;
    } catch (error) {
      held.box = null;
      throw error;
    }
  };

  const write = async (path: string, text: string): Promise<void> => {
    const box = await readBox();

    const content = new TextEncoder().encode(text);

    await box.copyIn([{ path, content }]);
  };

  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const remove: WiredPort<[], void> = kit.port((tx) => desktop.remove(tx.wired, 'main'));

  const feature = kit.feature({
    operations: {
      'studio.click': kit.operation({
        description: 'Clicks on the desktop.',
        input: WORDS,
        output: z.string(),
        impact: () => ({
          ...impact,
          destinations: [{ kind: 'host', id: 'garden.test' }],
          uses: [DESKTOP],
        }),
        describe: (input) => ({ sentence: `Click ${input.words}`, fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: WORDS,
          retry: { kind: 'repeatable' },
          attempt: async (intent) => {
            await write('clicked', intent.words);

            return intent.words;
          },
          record: (_tx, intent, outcome) => {
            const result = outcome.kind === 'done' ? done(intent.words) : undefined;

            return Promise.resolve(result);
          },
        },
      }),
      'studio.type': kit.operation({
        description: 'Types on the desktop at once.',
        input: WORDS,
        output: z.string(),
        refusal: TAKEN,
        impact: () => ({ ...impact, uses: [DESKTOP] }),
        describe: (input) => ({ sentence: `Type ${input.words}`, fields: [] }),
        check: async (_input, tx) => {
          const holds = await tx.readHolds([DESKTOP]);

          return holds.length === 0 ? undefined : refuse({ kind: 'someone-has-the-desktop' });
        },
        prepare: (input) => write('typed', input.words),
        apply: (_tx, input) => Promise.resolve(done(input.words)),
      }),
      'studio.take': kit.operation({
        description: 'Takes the desktop over.',
        input: z.object({}),
        output: z.null(),
        impact: () => impact,
        describe: () => ({ sentence: 'Take the desktop', fields: [] }),
        apply: async (tx) => {
          await tx.hold(DESKTOP, 'taken');

          return done(null);
        },
      }),
      'studio.give-back': kit.operation({
        description: 'Gives the desktop back.',
        input: z.object({}),
        output: z.null(),
        impact: () => impact,
        describe: () => ({ sentence: 'Give the desktop back', fields: [] }),
        apply: async (tx) => {
          await tx.release(DESKTOP, 'taken');

          return done(null);
        },
      }),
    },
    workers: [
      kit.worker({
        name: 'rest',
        everyMs: 60_000,
        work: async (ctx) => {
          const isNeeded = await ctx.read(async (tx) => {
            const questions = await tx.readOpenQuestionCount(DESKTOP);
            const holds = await tx.readHolds([DESKTOP]);

            return questions > 0 || holds.length > 0;
          });

          if (isNeeded || held.watchers > 0 || ctx.atMs - held.usedAtMs < IDLE_MS) {
            return { nextAtMs: null };
          }

          const box = held.box;

          held.box = null;

          const open = await box;

          await open?.close();

          return { nextAtMs: null };
        },
      }),
    ],
  });

  const shared: Desktop = { uses: [DESKTOP], write };

  return {
    feature,
    desktop: shared,
    remove,
    read: async (path: string): Promise<string> => {
      const box = await readBox();
      const [file] = await box.copyOut([path]);

      return new TextDecoder().decode(file?.content);
    },
    readIsNew: async () => {
      const box = await readBox();

      return box.isNew;
    },

    // A person who watches keeps it awake and acts on nothing.
    watch: async () => {
      held.watchers += 1;

      await readBox();

      return () => {
        held.watchers -= 1;
        held.usedAtMs = options.clock.now();
      };
    },
  };
}

async function carryFiles(from: Guest, to: Guest): Promise<void> {
  const paths = await from.readFilePaths('/');
  const files = await from.copyOut(paths);

  await to.copyIn(files);

  const carried = await to.readFilePaths('/');

  if (paths.some((path) => !carried.includes(path))) {
    throw new Error('the new disk lacks a file of the old one');
  }
}
