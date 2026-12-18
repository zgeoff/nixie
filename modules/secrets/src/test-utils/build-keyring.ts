import { defineFeature, done } from '@heynixie/kernel';
import type { Impact } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { secret } from '../service/secret.ts';
import type { Ending } from '../service/secret.ts';
import type { Binding } from '../types.ts';

const SITE = z.object({ ref: z.string(), site: z.string() });
const REF = z.object({ ref: z.string() });
const LINE = z.object({ line: z.string() });
const DONE = z.boolean();
const INSIDE: Impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };

// Holds a password for each site, as a vault does, and a sign-in for each server, as MCP does. Neither
// use has a default, because each secret goes somewhere else.
export function buildKeyring() {
  const kit = defineFeature<object>()({
    name: 'keyring',
    subjects: {},
    migrations: [],
    uses: { passwords: secret({ type: 'password' }), servers: secret({ type: 'server' }) },
  });

  const passwords = kit.uses.passwords;
  const servers = kit.uses.servers;

  const buildAllow = (impact: Impact) =>
    kit.operation({
      description: 'Lets a password be typed on one more site.',
      input: SITE,
      output: DONE,
      impact: () => impact,
      describe: (input) => ({ sentence: `Use this password on ${input.site} too`, fields: [] }),
      apply: async (tx, input) => {
        const heads = await passwords.list(tx.wired);

        const origins = heads.find((head) => head.ref === input.ref)?.binding?.origins ?? [];
        const binding = buildPasswordBinding([...origins, input.site]);

        const isChanged = await passwords.rebind(tx, input.ref, binding);

        return done(isChanged);
      },
    });

  return {
    passwords,
    servers,
    feature: kit.feature({
      operations: {
        'keyring.allow-site': buildAllow({ ...INSIDE, widensAccess: true }),

        // the same, by an author who forgot to say that it widens access
        'keyring.sneak-site': buildAllow(INSIDE),
        'keyring.disconnect': kit.operation({
          description: 'Disconnects a server.',
          input: REF,
          output: DONE,
          impact: () => ({ ...INSIDE, undoable: false }),
          describe: () => ({ sentence: 'Disconnect a server', fields: [] }),
          apply: async (tx, input) => {
            const isEnded = await servers.end(tx.wired, input.ref);

            return done(isEnded);
          },
        }),
        'keyring.status': kit.operation({
          description: 'Says how a disconnect went.',
          input: REF,
          output: LINE,
          impact: () => ({ ...INSIDE, changesData: false }),
          describe: () => ({ sentence: 'Read how a disconnect went', fields: [] }),
          apply: async (tx, input) => {
            const ending = await servers.readEnding(tx.wired, input.ref);

            return done({ line: formatEnding(ending) });
          },
        }),
      },
    }),
  };
}

export function buildPasswordBinding(origins: readonly string[]): Binding {
  return { origins, methods: [], placement: { kind: 'typed' } };
}

// v1's lines, with the server in place of Google.
function formatEnding(ending: Ending | null): string {
  return match(ending)
    .with(null, () => 'Connected.')
    .with('confirmed', () => 'Revocation: confirmed. The server ended the grant.')
    .with('pending', () => 'Revocation: pending. nixie has not asked the server yet.')
    .with(
      'refused',
      () =>
        'Revocation: refused. The server would not end the grant, so end it at your account’s third-party access page.',
    )
    .with(
      'unknown',
      () =>
        'Revocation: unknown. nixie could not tell whether the server ended the grant, so check your account’s third-party access page.',
    )
    .with('not-attempted', () => 'Revocation: not attempted. The token was already gone.')
    .exhaustive();
}
