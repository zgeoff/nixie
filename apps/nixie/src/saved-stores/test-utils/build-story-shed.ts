import { defineFeature, done } from '@heynixie/kernel';
import type { Impact } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { AddToNixie } from '../../start/test-utils/start-test-nixie.ts';
import { STORY_MARK } from './constants.ts';
import { STORY_SECRETS } from './story-secrets.ts';

const NAMED = z.object({ name: z.string() });
const REF = z.object({ ref: z.string() });
const NOTHING = z.object({});

const CHANGES: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

// Holds the story's secrets, because no feature of the standard distribution keeps one. A saved store
// names its operations and its type of secret, so both stay for good. An action takes the name of a
// secret and never its value, as the value would otherwise be stored in the action too.
export function buildStoryShed(): ReturnType<AddToNixie> {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: {},
    migrations: [],
    uses: {
      keys: secrets.use({
        type: 'key',
        sites: {
          origins: ['https://shed.orchard.test'],
          methods: ['GET'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
      }),
    },
  });

  const keys = kit.uses.keys;

  const feature = kit.feature({
    operations: {
      'shed.keep': kit.operation({
        description: "Keeps one of the story's secrets.",
        input: NAMED,
        output: REF,
        impact: () => CHANGES,
        describe: (input) => ({ sentence: `Keep the key of the ${input.name}.`, fields: [] }),
        apply: async (tx, input) => {
          const secret = STORY_SECRETS.get(input.name);

          invariant(secret !== undefined, `the story has no key of the ${input.name}`);

          const ref = await keys.put(tx, secret);

          return done({ ref });
        },
      }),
      'shed.replace': kit.operation({
        description: 'Gives a kept secret a new value.',
        input: REF,
        output: REF,
        impact: () => CHANGES,
        describe: () => ({ sentence: 'Replace a key.', fields: [] }),
        apply: async (tx, input) => {
          const ref = await keys.put(tx, {
            ref: input.ref,
            value: `${STORY_MARK}-replaced-key-larkspur`,
          });

          return done({ ref });
        },
      }),
      'shed.remove': kit.operation({
        description: 'Removes a kept secret.',
        input: REF,
        output: z.boolean(),
        impact: () => CHANGES,
        describe: () => ({ sentence: 'Remove a key.', fields: [] }),
        apply: async (tx, input) => {
          const isRemoved = await keys.remove(tx, input.ref);

          return done(isRemoved);
        },
      }),
      'shed.list': kit.operation({
        description: 'Lists the secrets, with where each may go.',
        input: NOTHING,
        output: z.json(),
        impact: () => ({ ...CHANGES, changesData: false }),
        describe: () => ({ sentence: 'List the keys.', fields: [] }),
        apply: async (tx) => {
          const list = await keys.list(tx);

          // trouble is left out, because nixie holds it only in memory.
          const kept = list.kept.map((entry) => ({
            ref: entry.ref,
            label: entry.label,
            sites: entry.sites,
            isEnded: entry.isEnded,
            isTooShortToScrub: entry.isTooShortToScrub,
          }));

          return done(z.json().parse({ kept, removed: list.removed }));
        },
      }),
    },
  });

  return {
    features: [feature],
    rows: {
      'shed.keep': ['you'],
      'shed.replace': ['you'],
      'shed.remove': ['you'],
      'shed.list': ['you'],
    },
  };
}
