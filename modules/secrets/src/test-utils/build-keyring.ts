import { defineFeature, done, refuse } from '@heynixie/kernel';
import type { Impact, JsonObject, ReadDb } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { SHORTEST_SCRUBBED_LENGTH } from '../scrub/constants.ts';
import type { FetchWithSecret } from '../sealed/types.ts';
import type { RemovedSecret, Sites } from '../service/attach-use.ts';
import { secrets } from '../service/secrets.ts';

const SITE = z.object({ ref: z.string(), site: z.string() });
const REF = z.object({ ref: z.string() });
const ANY_REF = z.object({ ref: z.unknown() });
const LEAK = REF.extend({ into: z.enum(['result', 'event']) });
const LINE = z.object({ line: z.string() });
const SWITCH = REF.extend({ isOn: z.boolean() });
const DONE = z.boolean();
const WARNING = z.object({ label: z.string(), warning: z.string().nullable() });

// v1's words
const OFF = 'Off: you turned it off, and it keeps its grant';
const INSIDE: Impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };

interface KeyringTables {
  readonly keyring_off: { ref: string };
}

// Holds a password for each site, as a vault does, and a sign-in for each server, as MCP does.
// Neither use has a default, because each secret goes somewhere else.
export function buildKeyring(fetch: FetchWithSecret) {
  const kit = defineFeature<KeyringTables>()({
    name: 'keyring',
    subjects: { leak: { shortIDPrefix: 'lea' }, server: { shortIDPrefix: 'srv' } },
    migrations: [
      {
        name: 'create-off',
        up: (db) =>
          db.schema
            .createTable('keyring_off')
            .addColumn('ref', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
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

        const origins = list.kept.find((entry) => entry.ref === input.ref)?.sites?.origins ?? [];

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
        // The feature's own switch. A server that is off keeps its sign-in, and only this feature
        // asks.
        kit.projection({
          name: 'off',
          version: '1',
          kinds: ['keyring.switched'],
          reset: async (db) => {
            await db.deleteFrom('keyring_off').execute();
          },
          apply: async (db, event) => {
            const ref = event.subject.id;

            await db.deleteFrom('keyring_off').where('ref', '=', ref).execute();

            if (event.clear['isOn'] === false) {
              await db.insertInto('keyring_off').values({ ref }).execute();
            }
          },
          forget: () => Promise.resolve(),
        }),
        kit.projection({
          name: 'leaks',
          version: '1',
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

        // v1's warning, for each password the scrub leaves alone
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
              warning: entry.isTooShortToScrub ? warning : null,
            }));

            return done(entries);
          },
        }),
        'keyring.switch': kit.operation({
          description: 'Turns a server on or off.',
          input: SWITCH,
          output: DONE,
          impact: () => INSIDE,
          describe: (input) => ({
            sentence: input.isOn ? 'Turn a server on' : 'Turn a server off',
            fields: [],
          }),
          apply: async (tx, input) => {
            await tx.append({
              kind: 'keyring.switched',
              subject: { type: 'keyring.server', id: input.ref },
              clear: { isOn: input.isOn },
            });

            return done(true);
          },
        }),
        'keyring.call': kit.operation({
          description: 'Calls a server.',
          input: SITE,
          output: LINE,
          refusal: LINE,
          describeRefusal: (refusal) => refusal.line,
          check: async (input, tx) => {
            const isOff = await readIsOff(tx, input.ref);

            return isOff ? refuse({ line: OFF }) : undefined;
          },
          impact: (input) => ({
            ...INSIDE,
            destinations: [{ kind: 'host', id: new URL(input.site).host }],
          }),
          describe: () => ({ sentence: 'Call a server', fields: [] }),
          apply: (tx, input) => tx.send(input),
          send: {
            intent: SITE,
            retry: { kind: 'repeatable' },
            waitMs: 10_000,
            attempt: async (intent, context) => {
              const reply = await fetch(`${intent.site}/mcp/call`, {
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
            const isOff = await readIsOff(tx, input.ref);
            const list = await servers.list(tx);

            const removed = list.removed.find((entry) => entry.ref === input.ref);
            const live = isOff ? OFF : 'Connected.';
            const line = removed === undefined ? live : formatOutcome(removed.outcome);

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

interface OffReader {
  readonly db: ReadDb<KeyringTables>;
}

async function readIsOff(tx: OffReader, ref: string): Promise<boolean> {
  const row = await tx.db
    .selectFrom('keyring_off')
    .select('ref')
    .where('ref', '=', ref)
    .executeTakeFirst();

  return row !== undefined;
}

export function buildPasswordSites(origins: readonly string[]): Sites {
  return { origins, methods: [], placement: { kind: 'typed' } };
}

// v1's lines, with the server in place of Google.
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
