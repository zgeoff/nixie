import { EVENTS_OWNER } from '@heynixie/events';
import { createKernelPorts, defineFeature, done } from '@heynixie/kernel';
import type { ActionID, Ruling } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { TestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import type { FillRequest } from '../sealed/types.ts';
import { secrets } from '../service/secrets.ts';
import type { FillPage } from '../use/types.ts';
import { createStandInBrowser } from './create-stand-in-browser.ts';
import type { StandInFill } from './create-stand-in-browser.ts';
import { readStoreRows } from './read-store-rows.ts';
import { seedMarkedProjection } from './seed-marked-projection.ts';
import { seedSkippedLock } from './seed-skipped-lock.ts';
import { seedSkippedPair } from './seed-skipped-pair.ts';

const REF = z.object({ ref: z.string() });
const NEW = z.object({ value: z.string(), label: z.string(), lockWith: z.string().optional() });
const REFS = z.object({ refs: z.array(z.string()) });
const REPLACED = z.object({ ref: z.string(), value: z.string() });
const VERSION = z.object({ secret: REF });
const task = { type: 'safe.task', id: 'task-1' } as const;

interface AskedAct {
  readonly operation: string;
  readonly input: unknown;
}

interface LockHostOptions {
  // The browser that fills a page; a stand-in by default.
  readonly fillPage?: FillPage;

  // running starts the worker loops; none by default.
  readonly workers?: 'running';
}

// A host with a safe, whose passwords can be locked, and with the browser's calls to nixie.
export async function startLockHost(options: LockHostOptions = {}) {
  const live = new Set<string>();
  const asks = new Set<string>();
  const namedAs = new Map<string, string | null>();

  // Runs once, as the service next reads the work behind an action.
  const interruption: { run: (() => void) | null } = { run: null };

  // Runs once, as the service next asks which secrets a sign-in opens.
  const naming: { run: (() => void) | null } = { run: null };
  const lines: string[] = [];
  const ports = createKernelPorts();
  const browser = createStandInBrowser();
  const filling = { isTwice: false };

  const alsoKnown = new Set<string>();

  const create = () => {
    const service = secrets.create({
      alsoKnown,
      locks: {
        isPasskeyLive: (_wired, passkeyID) => Promise.resolve(live.has(passkeyID)),
        readAskedAction: ports.readAskedAction,
        readActionWork: (wired, actionID) => {
          const run = interruption.run;

          interruption.run = null;
          run?.();

          return ports.readActionWork(wired, actionID);
        },
        opens: {
          'safe.unlock': (_wired, input) => Promise.resolve([REF.parse(input).ref]),
          'safe.sign-in': (_wired, input) => {
            const run = naming.run;

            naming.run = null;
            run?.();

            const named = REFS.parse(input).refs.flatMap((ref) => {
              const name = namedAs.get(ref);

              return name === null ? [] : [name ?? ref];
            });

            return Promise.resolve(named);
          },
          'safe.replace': (_wired, input) => Promise.resolve([REPLACED.parse(input).ref]),
          'safe.put': (_wired, input) => {
            const lockWith = NEW.parse(input).lockWith;
            const refs = lockWith === undefined ? [] : [lockWith];

            return Promise.resolve(refs);
          },
        },
      },
    });

    const drive = options.fillPage;

    const fill =
      drive === undefined
        ? browser.takeSecrets(service.unsealing)
        : (request: FillRequest) => service.unsealing.fillPage(request, drive);

    const safe = buildSafe(async (request) => {
      if (filling.isTwice) {
        await fill(request);
      }

      return fill(request);
    });

    return { service, safe };
  };

  const first = create();
  const service = first.service;
  const safe = first.safe;

  const testHost = await startTestHost({
    features: [safe.feature],
    services: [service],
    ports,
    workers: options.workers ?? 'manual',
    scrubText: service.scrubText,
    log: (...line) => {
      lines.push(JSON.stringify(line));
    },
    policy: (_wired, input) => {
      const ruling: Ruling =
        asks.has(input.operation) && input.check.kind === 'new'
          ? { kind: 'ask', reason: { text: 'you said so', credits: [] } }
          : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  await testHost.write(safe.feature, async (tx) => {
    await tx.append({ kind: 'safe.task-opened', subject: task });
  });

  const you = testHost.capability();

  const readView = async () => {
    const view = await service.readLock();

    invariant(view, 'there is a key pair');

    return view;
  };

  // The private half and the key of the lock that the act opens, as the page finds them.
  const readTap = async (client: TestLockClient, passkeyID: string, asked: AskedAct) => {
    const needs = await service.readLockNeeds(asked);

    const copy = needs?.copies.find((entry) => entry.passkeyID === passkeyID)?.copy;

    invariant(needs?.opens && copy !== undefined, 'the act opens a lock that the passkey opens');

    const privateKey = client.openCopy(copy, { kind: 'passkey', passkeyID }, needs.salt);

    invariant(privateKey, 'the copy opens');

    const key = client.openSealedKey(needs.opens.sealedKey, privateKey);

    invariant(key !== null, 'the private half opens the key of the lock');

    return { given: { lockID: needs.opens.lockID, key, passkeyID }, for: needs.for };
  };

  return {
    live,
    asks,

    // What the distribution calls a ref that a sign-in opens, or null where it names none.
    namedAs,
    lines,
    service,
    testHost,
    you,
    browser,

    // Makes each sign-in fill its page twice in one attempt.
    setFillTwice: () => {
      filling.isTwice = true;
    },
    readView,
    readTap,
    clock: testHost.clock,
    duringNextWorkRead: (run: () => void) => {
      interruption.run = run;
    },
    duringNextNaming: (run: () => void) => {
      naming.run = run;
    },
    setUp: async (client: TestLockClient, passkeyID: string, code: string) => {
      const needs = await service.readLockNeeds({ operation: 'secrets.set-up-lock', input: {} });

      invariant(needs, 'a set-up needs the salt');

      const passkey = { kind: 'passkey', passkeyID } as const;
      const recovery = { kind: 'recovery', code } as const;
      const copy = client.sealCopy(client.privateKey, passkey, needs.salt);
      const recoveryCopy = client.sealCopy(client.privateKey, recovery, needs.salt);

      return you.act('secrets.set-up-lock', {
        publicKey: client.publicKey,
        passkeyID,
        copy,
        recoveryCopy,
      });
    },
    put: async (value: string, lockWith?: string) => {
      const added = await you.act('safe.put', {
        value,
        label: 'shed',
        ...(lockWith === undefined ? {} : { lockWith }),
      });

      invariant(added.kind === 'done', () => `the put ended ${JSON.stringify(added)}`);

      return added.value.ref;
    },

    // Forgets a locked secret as you do from outside secrets, by the subject of its locked version.
    forget: async (ref: string) => {
      const events = await testHost.readOpenedLog();

      const subject = events.findLast(
        (event) => VERSION.safeParse(event.envelope.clear).data?.secret.ref === ref,
      )?.envelope.subject;

      invariant(subject, 'the log holds a version of the secret');

      return you.act('kernel.forget', { subject });
    },

    // Removes a secret as its feature does.
    remove: (ref: string) =>
      testHost.host.writePorts((wired) => safe.passwords.remove({ wired }, ref)),
    lock: async (refs: readonly string[]) => {
      const locked = await you.act('safe.lock', { refs: [...refs] });

      invariant(locked.kind === 'done', () => `the lock ended ${JSON.stringify(locked)}`);

      return locked.value.lockID;
    },

    // Signs in at the page with the key that a tap of the passkey opens, and gives how it ended.
    signInWithTap: async (client: TestLockClient, passkeyID: string, refs: readonly string[]) => {
      const tap = await readTap(client, passkeyID, { operation: 'safe.sign-in', input: { refs } });

      const started: { actionID: ActionID | null } = { actionID: null };

      await service.runWithTapKey(tap.given, tap.for, async (noteAction) => {
        const result = await you.act(
          'safe.sign-in',
          { refs: [...refs] },
          {
            onStarted: noteAction,
          },
        );

        started.actionID = 'actionID' in result ? result.actionID : null;

        return result.kind === 'sending';
      });

      return started.actionID;
    },

    // Acts with the key that a tap of the passkey opens, as the web server does.
    actWithTap: async (
      client: TestLockClient,
      passkeyID: string,
      operation: string,
      input: object,
    ) => {
      const tap = await readTap(client, passkeyID, { operation, input });

      const acted: { result: unknown } = { result: null };

      const run = await service.runWithTapKey(tap.given, tap.for, async (noteAction) => {
        const result = await you.actByName(operation, input, { onStarted: noteAction });

        acted.result = result;

        return result.kind !== 'refused' && result.kind !== 'failed';
      });

      return { run, result: acted.result };
    },

    // Acts as you do for the task, and says which action it started.
    actForTask: (operation: string, input: object, onStarted: (actionID: ActionID) => void) =>
      testHost.capability(undefined, { cause: [task] }).actByName(operation, input, { onStarted }),

    // Asks to unlock, as work of the task.
    askUnlock: async (ref: string) => {
      asks.add('safe.unlock');

      const asked = await testHost
        .capability(undefined, { cause: [task] })
        .act('safe.unlock', { ref });

      invariant(asked.kind === 'asked', () => `the unlock ended ${JSON.stringify(asked)}`);

      return asked.actionID;
    },

    // What an action came to, once no send of it is under way.
    readEnded: (actionID: ActionID) =>
      waitFor(async () => {
        const read = await you.act('kernel.result', { actionID });

        const ended = read.kind === 'done' ? read.value.result : null;

        invariant(ended !== null && ended.kind !== 'sending', 'the action ended');

        return ended;
      }),

    // The card that waits, as an approval of it names it.
    readApproval: () =>
      waitFor(async () => {
        const read = await you.act('kernel.questions', { state: 'open' });

        const question = read.kind === 'done' ? read.value.at(-1) : undefined;

        invariant(question?.description.kind === 'drawn', 'a card waits');

        return {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        };
      }),

    // Leaves the key of a tap with an action that goes on waiting, and answers whether it was taken.
    holdKey: async (client: TestLockClient, passkeyID: string, actionID: ActionID, ref: string) => {
      const tap = await readTap(client, passkeyID, { operation: 'safe.unlock', input: { ref } });

      return service.runWithTapKey(tap.given, { actionID }, () => Promise.resolve(true));
    },

    // Unlocks with whatever key the action holds.
    unlockAs: (actionID: ActionID, ref: string) =>
      testHost.host.writePorts((wired) =>
        safe.passwords.unlock({ wired, action: { id: actionID, widensAccess: false } }, ref),
      ),
    endPasskey: async (passkeyID: string) => {
      live.delete(passkeyID);

      await testHost.host.writePorts((wired) => service.handlePasskeyEnd(wired, passkeyID));
    },

    // Starts nixie again on the same store. What was only in memory is gone.
    restart: async () => {
      const next = create();

      const restarted = await testHost.restart([next.safe.feature], [next.service]);

      return restarted.capability();
    },

    // Signs in as work of the task.
    askSignIn: async (refs: readonly string[]) => {
      const asked = await testHost
        .capability(undefined, { cause: [task] })
        .act('safe.sign-in', { refs: [...refs] });

      invariant(asked.kind === 'sending', asked.kind);

      return asked.actionID;
    },
    holdTask: () => testHost.write(safe.feature, (tx) => tx.hold(task, 'limit')),
    releaseTask: () => testHost.write(safe.feature, (tx) => tx.release(task, 'limit')),
    stopTask: () => testHost.write(safe.feature, (tx) => tx.stopCause(task)),

    // The last forget in the log, which makes a backup due when it moves.
    readLastForgetSeq: () => testHost.read(safe.feature, (tx) => tx.readLastForgetSeq()),

    // Leaves the store as a rebuild that skipped the locked secret does, until a start rebuilds it.
    skipLockedSecret: (ref: string) => seedSkippedLock(testHost.store, ref),

    markProjection: (name: string) => seedMarkedProjection(testHost.store, name),

    skipPair: () => seedSkippedPair(testHost.store),

    // How many secrets the store holds as locked.
    readLockedCount: async () => {
      const read = await testHost.store.withReadTransaction((tx) =>
        sql`select ref from secrets_secret_current where lock_id is not null`.execute(
          EVENTS_OWNER.toTables(tx),
        ),
      );

      return read.rows.length;
    },

    // How many locks have their key in the store.
    readLockKeyCount: async () => {
      const read = await testHost.store.withReadTransaction((tx) =>
        sql`select lock_id from secrets_locks`.execute(EVENTS_OWNER.toTables(tx)),
      );

      return read.rows.length;
    },

    // How many parts of the key pair the store holds.
    readPairRows: async () => {
      const [pairs, recovery, copies] = await testHost.store.withReadTransaction((tx) => {
        const db = EVENTS_OWNER.toTables(tx);

        return Promise.all([
          sql`select * from secrets_lock_pair`.execute(db),
          sql`select * from secrets_recovery_copy`.execute(db),
          sql`select * from secrets_lock_copies`.execute(db),
        ]);
      });

      return {
        pairs: pairs.rows.length,
        recovery: recovery.rows.length,
        copies: copies.rows.length,
      };
    },

    // Every row of the store, and every payload that nixie can open.
    readEverything: async () => {
      const tables = await readStoreRows(testHost.store);

      const rows = tables
        .flatMap((table) => table.rows)
        .flatMap((row) => Object.values(row).map((cell) => formatCell(cell)));

      const kinds = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx).selectFrom('events_log').select('kind').distinct().execute(),
      );

      const payloads = await Promise.all(kinds.map((row) => testHost.readKindPayloads(row.kind)));

      return [...rows, JSON.stringify(payloads), ...lines].join('\n');
    },
  };
}

const LABEL = z.object({ label: z.string() });
const LINE = z.object({ line: z.string().nullable() });
const LOCK = z.object({ lockID: z.string() });
const inside = { changesData: true, undoable: false, destinations: [], widensAccess: false };

function buildSafe(fill: StandInFill) {
  const kit = defineFeature<object>()({
    name: 'safe',
    subjects: { task: { shortIDPrefix: 'tsk' } },
    migrations: [],
    uses: {
      passwords: secrets.use({
        type: 'password',
        isRevealable: true,
        sites: { origins: ['https://shed.test'], methods: [], placement: { kind: 'typed' } },
      }),
    },
  });

  const passwords = kit.uses.passwords;

  const feature = kit.feature({
    projections: [
      kit.projection({
        name: 'tasks',
        version: 1,
        kinds: ['safe.task-opened'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'safe.put': kit.operation({
        description: 'Keeps a password.',
        input: NEW,
        secret: { input: ['value'] },
        output: REF,
        impact: () => inside,
        describe: () => ({ sentence: 'Keep a password', fields: [] }),
        apply: async (tx, input) => {
          const added = await passwords.put(tx, {
            value: input.value,
            label: input.label,
            ...(input.lockWith === undefined ? {} : { lockWith: input.lockWith }),
          });

          return done({ ref: added.ref });
        },
      }),
      'safe.replace': kit.operation({
        description: 'Keeps a new password in place of one.',
        input: REPLACED,
        secret: { input: ['value'] },
        output: REF,
        impact: () => inside,
        describe: () => ({ sentence: 'Replace a password', fields: [] }),
        apply: async (tx, input) => {
          await passwords.put(tx, { ref: input.ref, value: input.value });

          return done({ ref: input.ref });
        },
      }),
      'safe.make': kit.operation({
        description: 'Makes a password and keeps it.',
        input: LABEL,
        output: REF,
        impact: () => inside,
        describe: () => ({ sentence: 'Make a password', fields: [] }),
        apply: async (tx, input) => {
          const made = await passwords.put(tx, { make: {}, label: input.label });

          return done({ ref: made.ref });
        },
      }),
      'safe.lock': kit.operation({
        description: 'Locks passwords under one key.',
        input: REFS,
        output: LOCK,
        impact: () => inside,
        describe: () => ({ sentence: 'Lock passwords', fields: [] }),
        apply: async (tx, input) => {
          const locked = await passwords.lock(tx, input.refs);

          return done(locked);
        },
      }),
      'safe.sign-in': kit.operation({
        description: 'Types passwords into the page in tab t1.',
        input: REFS,
        output: LINE,
        impact: () => ({ ...inside, destinations: [{ kind: 'host', id: 'shed.test' }] }),
        describe: () => ({ sentence: 'Sign in at the shed', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: REFS,
          retry: { kind: 'never' },
          attempt: async (intent, context) => {
            const report = await fill({
              attempt: context,
              tab: 't1',
              fields: intent.refs.map((ref, index) => ({
                control: `E${String(index + 1)}`,
                secret: passwords.seal(ref),
              })),
              submit: 'E9',
            });

            return report.kind;
          },
          record: (_tx, _intent, outcome) => {
            const answer = outcome.kind === 'done' ? done({ line: outcome.sent }) : undefined;

            return Promise.resolve(answer);
          },
        },
      }),
      'safe.unlock': kit.operation({
        description: 'Unlocks a password.',
        input: REF,
        output: REF,
        impact: () => inside,
        describe: () => ({ sentence: 'Unlock a password', fields: [] }),
        apply: async (tx, input) => {
          await passwords.unlock(tx, input.ref);

          return done(input);
        },
      }),
    },
  });

  return { feature, passwords };
}

function formatCell(cell: unknown): string {
  return cell instanceof Uint8Array ? Buffer.from(cell).toString('utf8') : String(cell);
}
