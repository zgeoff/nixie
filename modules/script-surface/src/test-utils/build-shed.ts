import { defineFeature, done, field, refuse } from '@heynixie/kernel';
import { z } from 'zod';

const impact = { changesData: false, undoable: true, destinations: [], widensAccess: false };
const LAST_OPEN_MS = Date.parse('2027-01-03T22:00:00Z');
const lookInput = z.strictObject({ atMs: field.time().exactOptional() });
const lookOutput = z.object({ openedAtMs: field.time() });
const doorInput = z.strictObject({ door: z.string() });
const doorRefusal = z.object({ lockedBy: z.string() });
const letter = z.strictObject({ letter: z.string() });
const letterInput = z.strictObject({});

// Things that a script reads: look gives a time, open-door refuses a locked door, and read-letter gives
// something private.
export function buildShed() {
  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  return kit.feature({
    operations: {
      'shed.look': kit.operation({
        description: 'Says when the shed was last open.',
        input: lookInput,
        output: lookOutput,
        impact: () => impact,
        describe: () => ({ sentence: 'Look at the shed', fields: [] }),
        apply: (_tx, input) => done({ openedAtMs: input.atMs ?? LAST_OPEN_MS }),
      }),
      'shed.open-door': kit.operation({
        description: 'Opens a door of the shed.',
        input: doorInput,
        output: z.string(),
        refusal: doorRefusal,
        impact: () => impact,
        describe: () => ({ sentence: 'Open a door', fields: [] }),
        apply: (_tx, input) =>
          input.door === 'back' ? refuse({ lockedBy: 'a bolt' }) : done('open'),
      }),
      'shed.post': kit.operation({
        description: 'Posts a letter, and never hears whether it went.',
        input: letter,
        output: z.null(),
        impact: () => ({
          ...impact,
          changesData: true,
          destinations: [{ kind: 'host', id: 'post.test' }],
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Post a letter', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: letter,
          retry: { kind: 'never' },
          attempt: () => Promise.reject(new Error('the line went dead')),
          record: () => Promise.resolve(),
        },
      }),
      'shed.read-letter': kit.operation({
        description: 'Reads the letter in the shed.',
        input: letterInput,
        output: z.string(),
        isPrivate: () => true,
        impact: () => impact,
        describe: () => ({ sentence: 'Read a letter', fields: [] }),
        apply: () => done('dear gardener'),
      }),
    },
  });
}
