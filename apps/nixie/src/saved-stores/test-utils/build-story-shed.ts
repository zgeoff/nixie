import { files } from '@heynixie/files';
import { defineFeature, done, field } from '@heynixie/kernel';
import type { Impact } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import type { SecretHandle, Sites } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { AddToNixie } from '../../start/test-utils/types.ts';
import { STORY_MARK } from './constants.ts';
import { STORY_FILES } from './story-files.ts';
import { STORY_ACCOUNTS, STORY_SECRETS, STORY_SIGN_INS } from './story-secrets.ts';

const NAMED = z.object({ name: z.string() });
const REF = z.object({ ref: z.string() });
const LOCKED = z.object({ lockID: z.string() });
const SAVED = z.object({ file: field.file() });
const NOTHING = z.object({});

const KEY_SITES: Sites = {
  origins: ['https://shed.orchard.test'],
  methods: ['GET'],
  placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
};

const CHANGES: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

// Keeps the story's secrets, and saves files with options that you can't give. A saved store names its
// operations and its types of secret, so they stay for good. An action takes the name of a secret and
// never its value, as the value would otherwise be stored in the action too.
export function buildStoryShed(vault: Parameters<AddToNixie>[0]): ReturnType<AddToNixie> {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: {},
    migrations: [],
    uses: {
      files: files.use(),
      keys: secrets.use({ type: 'key', sites: KEY_SITES }),
      orchard: useAccount('orchard'),
      meadow: useAccount('meadow'),
      marsh: useAccount('marsh'),
      hill: useAccount('hill'),
      pond: useAccount('pond'),
      wood: useAccount('wood'),
      moor: useAccount('moor'),
    },
  });

  const { files: _files, keys, ...accounts } = kit.uses;
  const handles = [keys, ...Object.values(accounts)];

  // Each account has a type of its own, which its secret's name and ref both hold.
  const pickHandle = (name: string): SecretHandle => {
    const found = Object.entries(accounts).find(
      ([type]) => name === `${type}-account` || name.startsWith(`shed/${type}/`),
    );

    return found?.[1] ?? keys;
  };

  const shedFiles = kit.uses.files;

  const feature = kit.feature({
    operations: {
      'shed.keep': kit.operation({
        description: "Keeps one of the story's secrets.",
        input: NAMED,
        output: REF,

        // A sign-in is renewed and ended at its service under the action that kept it.
        impact: () => ({ ...CHANGES, contacts: [STORY_ACCOUNTS] }),
        describe: (input) => ({ sentence: `Keep the key of the ${input.name}.`, fields: [] }),
        apply: async (tx, input) => {
          const added = await pickHandle(input.name).put(tx, pickStorySecret(input.name));

          return done({ ref: added.ref });
        },
      }),
      'shed.keep-entry': kit.operation({
        description: "Keeps one of the story's secrets in the vault, where it can be locked.",
        input: NAMED,
        output: REF,
        impact: () => CHANGES,
        describe: (input) => ({ sentence: `Keep the key of the ${input.name}.`, fields: [] }),
        apply: async (tx, input) => {
          const added = await vault.entries.put(tx, pickStorySecret(input.name));

          return done({ ref: added.ref });
        },
      }),
      'shed.replace': kit.operation({
        description: 'Gives a kept secret a new value.',
        input: REF,
        output: REF,
        impact: () => CHANGES,
        describe: () => ({ sentence: 'Replace a key.', fields: [] }),
        apply: async (tx, input) => {
          const added = await pickHandle(input.ref).put(tx, {
            ref: input.ref,
            value: `${STORY_MARK}-replaced-key-larkspur`,
          });

          return done({ ref: added.ref });
        },
      }),
      'shed.remove': kit.operation({
        description: 'Removes a kept secret.',
        input: REF,
        output: z.boolean(),
        impact: () => CHANGES,
        describe: () => ({ sentence: 'Remove a key.', fields: [] }),
        apply: async (tx, input) => {
          const isRemoved = await pickHandle(input.ref).remove(tx, input.ref);

          return done(isRemoved);
        },
      }),
      'shed.lock': kit.operation({
        description: 'Locks a secret of the vault.',
        input: REF,
        output: LOCKED,
        impact: () => CHANGES,
        describe: () => ({ sentence: 'Lock a key.', fields: [] }),
        apply: async (tx, input) => {
          const locked = await vault.entries.lock(tx, [input.ref]);

          return done(locked);
        },
      }),
      'shed.save-file': kit.operation({
        description: "Saves one of the story's files.",
        input: NAMED,
        output: SAVED,
        impact: () => CHANGES,
        describe: (input) => ({ sentence: `Save ${input.name}.`, fields: [] }),
        prepare: (input) => {
          const file = pickStoryFile(input.name);

          return shedFiles.stage({
            name: `${STORY_MARK}-${input.name}`,
            mediaType: file.mediaType,
            bytes: new TextEncoder().encode(file.text),
          });
        },
        apply: async (tx, input, staged) => {
          const saved = await shedFiles.save(tx.wired, staged, pickStoryFile(input.name).options);

          return done({ file: saved.id });
        },
      }),
      'shed.list': kit.operation({
        description: 'Lists the secrets, with where each may go.',
        input: NOTHING,
        output: z.json(),
        impact: () => ({ ...CHANGES, changesData: false }),
        describe: () => ({ sentence: 'List the keys.', fields: [] }),
        apply: async (tx) => {
          const lists = await Promise.all(
            [...handles, vault.entries].map((handle) => handle.list(tx)),
          );

          return done(
            z.json().parse({
              kept: lists.flatMap((list) => list.kept),
              removed: lists.flatMap((list) => list.removed),
            }),
          );
        },
      }),
    },
  });

  return {
    features: [feature],
    rows: {
      'shed.keep': ['you'],
      'shed.keep-entry': ['you'],
      'shed.replace': ['you'],
      'shed.remove': ['you'],
      'shed.list': ['you'],
      'shed.lock': ['you'],
      'shed.save-file': ['you'],
    },
  };
}

function useAccount(type: keyof typeof STORY_SIGN_INS) {
  return secrets.use({ type, sites: KEY_SITES, signIn: STORY_SIGN_INS[type] });
}

function pickStorySecret(name: string) {
  const secret = STORY_SECRETS.get(name);

  invariant(secret !== undefined, `the story has no key of the ${name}`);

  return secret;
}

function pickStoryFile(name: string) {
  const file = STORY_FILES.get(name);

  invariant(file !== undefined, `the story has no file ${name}`);

  return file;
}
