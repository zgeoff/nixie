import { defineFeature, done } from '@heynixie/kernel';
import type { Impact, JsonObject } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { listBindings } from '../binding/list-bindings.ts';
import { SHORTEST_SCRUBBED_LENGTH } from '../scrub/constants.ts';
import type { RemovedSecret } from '../service/attach-use.ts';
import { secrets } from '../service/secrets.ts';
import type { Binding } from '../types.ts';
import type { StandInFill } from './create-stand-in-browser.ts';

const SITE = z.object({ ref: z.string(), site: z.string() });
const REF = z.object({ ref: z.string() });
const TAB = REF.extend({ tab: z.string() });
const ANY_REF = z.object({ ref: z.unknown() });
const LEAK = REF.extend({ into: z.enum(['result', 'event']) });
const LINE = z.object({ line: z.string() });
const DONE = z.boolean();
const WARNING = z.object({ label: z.string(), warning: z.string().nullable() });
const INSIDE: Impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };

// Holds a password for each site, as a vault does, and a sign-in for each server, as MCP does.
// Neither use has a default, because each secret goes somewhere else.
export function buildKeyring(fill: StandInFill) {
  const kit = defineFeature<object>()({
    name: 'keyring',
    subjects: {
      leak: { shortIDPrefix: 'lea', forget: 'plain' },
      server: { shortIDPrefix: 'srv', forget: 'plain' },
    },
    migrations: [],
    uses: {
      passwords: secrets.use({ type: 'password' }),
      servers: secrets.use({ type: 'server' }),
    },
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
        const list = await passwords.list(tx);

        const sites = list.kept.find((entry) => entry.ref === input.ref)?.sites;
        const origins = listBindings(sites ?? []).flatMap((binding) => binding.origins);

        await passwords.put(tx, {
          ref: input.ref,
          sites: buildPasswordSites([...origins, input.site]),
        });

        return done(true);
      },
    });

  return {
    passwords,
    servers,
    feature: kit.feature({
      projections: [
        kit.projection({
          name: 'leaks',
          version: 1,
          kinds: ['keyring.leaked'],
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
          forget: () => Promise.resolve(),
        }),
      ],
      operations: {
        'keyring.allow-site': buildAllow({ ...INSIDE, widensAccess: true }),

        // the same, by an author who forgot to say that it widens access
        'keyring.sneak-site': buildAllow(INSIDE),

        // an author who puts a sealed secret where nixie keeps things
        'keyring.leak': kit.operation({
          description: 'Leaks a sealed secret.',
          input: LEAK,
          output: z.unknown(),
          impact: () => INSIDE,
          describe: () => ({ sentence: 'Leak a sealed secret', fields: [] }),
          apply: async (tx, input) => {
            const sealed = servers.seal(input.ref);

            if (input.into === 'event') {
              await tx.append({
                kind: 'keyring.leaked',
                subject: tx.newSubject('keyring.leak'),
                copies: [],
                payload: toPayload(sealed),
              });
            }

            const leaked = input.into === 'result' ? sealed : null;

            return done(leaked);
          },
        }),

        // an author whose input takes anything, so a sealed secret passes its schema
        'keyring.forget-any': kit.operation({
          description: 'Forgets a server named by anything.',
          input: ANY_REF,
          output: DONE,
          impact: () => INSIDE,
          describe: () => ({ sentence: 'Forget a server', fields: [] }),
          apply: () => Promise.resolve(done(true)),
        }),

        // a warning for each password the scrub leaves alone
        'keyring.passwords': kit.operation({
          description: 'Lists the passwords, with a warning for each one too short to redact.',
          input: z.object({}),
          output: z.array(WARNING),
          impact: () => ({ ...INSIDE, changesData: false }),
          describe: () => ({ sentence: 'List the passwords', fields: [] }),
          apply: async (tx) => {
            const list = await passwords.list(tx);

            const warning = `its password is shorter than ${SHORTEST_SCRUBBED_LENGTH} characters, so nixie can't redact it`;

            const entries = list.kept.map((entry) => ({
              label: entry.label ?? '',
              warning: entry.isTooShortToScrub === true ? warning : null,
            }));

            return done(entries);
          },
        }),
        'keyring.call': kit.operation({
          description: 'Calls a server.',
          input: SITE,
          output: LINE,
          impact: (input) => ({
            ...INSIDE,
            destinations: [{ kind: 'host', id: new URL(input.site).host }],
            uses: [],
            price: 0,
          }),
          describe: () => ({ sentence: 'Call a server', fields: [] }),
          apply: (tx, input) => tx.send(input),
          send: {
            intent: SITE,
            retry: { kind: 'repeatable' },
            waitMs: 10_000,
            attempt: async (intent, context) => {
              const reply = await context.network.fetch(`${intent.site}/mcp/call`, {
                method: 'POST',
                secret: servers.seal(intent.ref),
                signal: context.signal,
              });

              return reply.text();
            },
            record: (_tx, _intent, outcome) => {
              const line = outcome.kind === 'done' ? outcome.sent : null;
              const answer = line === null ? undefined : done({ line });

              return Promise.resolve(answer);
            },
          },
        }),
        'keyring.sign-in': kit.operation({
          description: 'Signs in at a page in a tab.',
          input: TAB,
          output: LINE,
          impact: (input) => ({
            ...INSIDE,
            undoable: false,
            destinations: [{ kind: 'host', id: `${input.tab}.test` }],
            uses: [],
            price: 0,
          }),
          describe: () => ({ sentence: 'Sign in at a page', fields: [] }),
          apply: (tx, input) => tx.send(input),
          send: {
            intent: TAB,
            retry: { kind: 'never' },
            waitMs: 10_000,
            attempt: async (intent, context) => {
              const report = await fill({
                attempt: context,
                tab: intent.tab,
                fields: [{ control: 'E1', secret: passwords.seal(intent.ref) }],
                submit: 'E2',
              });

              return report.kind === 'filled' ? 'filled' : `stopped at the ${report.at.kind}`;
            },
            record: (_tx, _intent, outcome) => {
              const answer = outcome.kind === 'done' ? done({ line: outcome.sent }) : undefined;

              return Promise.resolve(answer);
            },
          },
        }),
        'keyring.disconnect': kit.operation({
          description: 'Disconnects a server.',
          input: REF,
          output: DONE,
          impact: () => ({ ...INSIDE, undoable: false }),
          describe: () => ({ sentence: 'Disconnect a server', fields: [] }),
          apply: async (tx, input) => {
            const isRemoved = await servers.remove(tx, input.ref);

            return done(isRemoved);
          },
        }),
        'keyring.status': kit.operation({
          description: 'Says how a disconnect went.',
          input: REF,
          output: LINE,
          impact: () => ({ ...INSIDE, changesData: false }),
          describe: () => ({ sentence: 'Read how a disconnect went', fields: [] }),
          apply: async (tx, input) => {
            const list = await servers.list(tx);

            const removed = list.removed.find((entry) => entry.ref === input.ref);
            const line = removed === undefined ? 'Connected.' : formatOutcome(removed.outcome);

            return done({ line });
          },
        }),
      },
    }),
  };
}

// What a careless cast makes of a sealed secret.
function toPayload(sealed: object): JsonObject {
  const payload: JsonObject = {};

  return Object.assign(payload, { sealed });
}

export function buildPasswordSites(origins: readonly string[]): Binding {
  return { origins, methods: [], placement: { kind: 'typed' } };
}

function formatOutcome(outcome: RemovedSecret['outcome']): string {
  return match(outcome)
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
