import { EVENTS_OWNER } from '@heynixie/events';
import { createKernelPorts } from '@heynixie/kernel';
import type { ActionID, Ruling, UntypedCapability, WiredRead } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import type { FillPage, FillRequest, PutSecret } from '@heynixie/secrets';
import {
  buildTestBrowsers,
  createStandInBrowser,
  readStoreRows,
  seedMarkedProjection,
} from '@heynixie/secrets/test-utils';
import { waitFor } from '@zgeoff/testing';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createVault } from '../create-vault.ts';
import type { Vault, VaultOptions } from '../create-vault.ts';
import type { TestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { buildSafe } from './build-safe.ts';
import { buildVaultParts } from './build-vault-parts.ts';
import { NEW, PAID, REF, REFS, REPLACED } from './constants.ts';
import { createFakePages } from './create-fake-pages.ts';
import { seedSkippedLock } from './seed-skipped-lock.ts';
import { seedSkippedPair } from './seed-skipped-pair.ts';

const VERSION = z.object({ secret: REF });
const job = { type: 'safe.job', id: 'job-1' } as const;

interface AskedAct {
  readonly operation: string;
  readonly input: unknown;
}

interface LockHostOptions {
  // The browser that fills a page; a stand-in by default.
  readonly fillPage?: FillPage;

  // running starts the worker loops; none by default.
  readonly workers?: 'running';

  // How the distribution sets the vault up, where a test needs another way.
  readonly vault?: Partial<
    Pick<VaultOptions, 'failedPagesKept' | 'isWider' | 'readGetsMail' | 'takesCards'>
  >;
}

// A host with a safe, whose passwords can be locked, and with the browser's calls to nixie.
export async function startLockHost(options: LockHostOptions = {}) {
  const live = new Set<string>();

  // The passkeys whose record nixie can't read now, so it can't tell whether they ended.
  const unread = new Set<string>();
  const asks = new Set<string>();

  // The hosts that a rule denies.
  const deniedHosts = new Set<string>();
  const namedAs = new Map<string, string | null>();

  // Runs once, as the service next reads the work behind an action.
  const interruption: { run: (() => void) | null } = { run: null };

  // Runs once, as the service next asks which secrets a sign-in opens.
  const naming: { run: (() => void) | null } = { run: null };
  const lines: string[] = [];
  const ports = createKernelPorts();
  const browser = createStandInBrowser();
  const pages = createFakePages(browser);

  // The text of each file that nixie kept, as it was stored.
  const keptFiles: string[] = [];

  // What the rules heard of each action, as they judged it.
  const ruled: { readonly operation: string; readonly effects: readonly string[] }[] = [];
  const filling = { isTwice: false };

  const alsoKnown = new Set<string>();

  // The vault reads the clock of the host, which comes up after it.
  const time: { now: () => number } = { now: () => 0 };

  const create = (vaultOptions = options.vault) => {
    const parts = buildVaultParts({
      browser: pages.buildBrowser((request) => fill(request)),
      scrubBytes: (bytes) => {
        const cut = service.scrubBytes(bytes);

        keptFiles.push(new TextDecoder().decode(cut));

        return cut;
      },
    });

    const vault = createVault({
      ...parts.options,
      ...vaultOptions,
      clock: { now: () => time.now() },
      isPasskeyLive: (_wired, passkeyID) => Promise.resolve(live.has(passkeyID)),
      hasPasskeyEnded: (_wired, passkeyID) =>
        Promise.resolve(!live.has(passkeyID) && !unread.has(passkeyID)),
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
        'safe.pay': async (wired, input): Promise<readonly string[]> => {
          const card = await vault.readCard(wired, PAID.parse(input).entryID);

          return card?.refs ?? [];
        },
        'safe.replace': (_wired, input) => Promise.resolve([REPLACED.parse(input).ref]),
        'safe.put': (_wired, input) => {
          const lockWith = NEW.parse(input).lockWith;
          const refs = lockWith === undefined ? [] : [lockWith];

          return Promise.resolve(refs);
        },
      },
    });

    const service = secrets.create({
      browsers: buildTestBrowsers(),
      alsoKnown,
      keyHolder: vault.keyHolder,
    });

    const drive = options.fillPage;

    const fill =
      drive === undefined
        ? browser.takeSecrets(service.unsealing)
        : (request: FillRequest) => service.unsealing.fillPage(request, drive);

    const safe = buildSafe(vault, async (request) => {
      if (filling.isTwice) {
        await fill(request);
      }

      return fill(request);
    });

    return { service, vault, safe, services: [service, ...parts.services] as const };
  };

  const first = create();
  const service = first.service;
  const vault = first.vault;
  const safe = first.safe;

  const testHost = await startTestHost({
    features: [safe, vault.feature],
    services: first.services,
    ports,
    workers: options.workers ?? 'manual',
    scrubText: service.scrubText,
    log: (...line) => {
      lines.push(JSON.stringify(line));
    },
    policy: (_wired, input) => {
      ruled.push({ operation: input.operation, effects: input.effects });

      if (input.impact.destinations.some((place) => deniedHosts.has(place.id))) {
        return Promise.resolve({ kind: 'deny', reason: { text: 'you blocked it', credits: [] } });
      }

      const ruling: Ruling =
        asks.has(input.operation) && input.check.kind === 'new'
          ? { kind: 'ask', reason: { text: 'you said so', credits: [] } }
          : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  time.now = testHost.clock.now;

  // The nixie that runs now, which a restart replaces.
  const running: {
    vault: Vault;
    testHost: Pick<typeof testHost, 'capability' | 'host' | 'restart'>;
  } = { vault, testHost };

  const read = <T>(work: (wired: WiredRead) => Promise<T>) => running.testHost.host.readPorts(work);

  await testHost.write(safe, async (tx) => {
    await tx.append({ kind: 'safe.job-opened', subject: job });
  });

  const you = testHost.capability();

  const readLock = async () => {
    const shown = await running.testHost.capability().act('vault.read-lock', {});

    invariant(shown.kind === 'done', () => `the read ended ${JSON.stringify(shown)}`);

    return shown.value.lock;
  };

  const readView = async () => {
    const view = await readLock();

    invariant(view, 'there is a key pair');

    return view;
  };

  // Every row and log line, and the payloads of the kinds that isOpened picks.
  const readWritten = async (isOpened: (kind: string) => boolean) => {
    const tables = await readStoreRows(testHost.store);

    const rows = tables
      .flatMap((table) => table.rows)
      .flatMap((row) => Object.values(row).map((cell) => formatCell(cell)));

    const kinds = await testHost.store.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx).selectFrom('events_log').select('kind').distinct().execute(),
    );

    const opened = kinds.filter((row) => isOpened(row.kind));

    const payloads = await Promise.all(opened.map((row) => testHost.readKindPayloads(row.kind)));

    return [...rows, JSON.stringify(payloads), ...lines].join('\n');
  };

  // The private half and the key of the lock that the act opens, as the page finds them.
  const readTap = async (client: TestLockClient, passkeyID: string, asked: AskedAct) => {
    const needs = await read((wired) => running.vault.readLockNeeds(wired, asked));

    const copy = needs?.copies.find((entry) => entry.passkeyID === passkeyID)?.copy;

    invariant(needs?.opens && copy !== undefined, 'the act opens a lock that the passkey opens');

    const privateKey = client.openCopy(copy, { kind: 'passkey', passkeyID }, needs.salt);

    invariant(privateKey, 'the copy opens');

    const key = client.openSealedKey(needs.opens.sealedKey, privateKey);

    invariant(key !== null, 'the private half opens the key of the lock');

    return { given: { keyID: needs.opens.keyID, key, passkeyID }, for: needs.for };
  };

  return {
    live,
    unread,
    asks,
    deniedHosts,

    // What the distribution calls a ref that a sign-in opens, or null where it names none.
    namedAs,
    lines,
    service,
    vault,
    testHost,
    readLock,
    readRevealNeeds: (ref: string) =>
      read((wired) =>
        running.vault.readLockNeeds(wired, { operation: 'secrets.reveal', input: { ref } }),
      ),
    readLockCopies: () => read(vault.readLockCopies),
    runWithTapKey: (
      given: Parameters<Vault['runWithTapKey']>[1],
      keyFor: Parameters<Vault['runWithTapKey']>[2],
      work: Parameters<Vault['runWithTapKey']>[3],
    ) => vault.runWithTapKey(read, given, keyFor, work),
    you,
    browser,
    pages,
    keptFiles,
    ruled,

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
      const needs = await read((wired) =>
        vault.readLockNeeds(wired, { operation: 'vault.set-up-lock', input: {} }),
      );

      invariant(needs, 'a set-up needs the salt');

      const passkey = { kind: 'passkey', passkeyID } as const;
      const recovery = { kind: 'recovery', code } as const;
      const copy = client.sealCopy(client.privateKey, passkey, needs.salt);
      const recoveryCopy = client.sealCopy(client.privateKey, recovery, needs.salt);

      return you.act('vault.set-up-lock', {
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

    // Asks for a forget of every part of the locks, as you do from outside the vault.
    forgetLockParts: async (asker: Pick<UntypedCapability, 'actByName'>) => {
      const events = await testHost.readOpenedLog();

      const parts = events
        .map((event) => event.envelope)
        .filter((envelope) => envelope.subject.type === 'vault.lock');

      const forgotten: string[] = [];

      for (const part of parts) {
        const result = await asker.actByName('kernel.forget', { subject: part.subject });

        forgotten.push(result.kind);
      }

      return forgotten;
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
      testHost.host.writePorts((wired) => vault.entries.remove({ wired }, ref)),
    lock: async (refs: readonly string[]) => {
      const locked = await you.act('safe.lock', { refs: [...refs] });

      invariant(locked.kind === 'done', () => `the lock ended ${JSON.stringify(locked)}`);

      return locked.value.lockID;
    },

    // Signs in at the page with the key that a tap of the passkey opens, and gives how it ended.
    signInWithTap: async (client: TestLockClient, passkeyID: string, refs: readonly string[]) => {
      const tap = await readTap(client, passkeyID, { operation: 'safe.sign-in', input: { refs } });

      const started: { actionID: ActionID | null } = { actionID: null };

      await vault.runWithTapKey(read, tap.given, tap.for, async (noteAction) => {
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

      const run = await running.vault.runWithTapKey(
        read,
        tap.given,
        tap.for,
        async (noteAction) => {
          const result = await running.testHost
            .capability()
            .actByName(operation, input, { onStarted: noteAction });

          acted.result = result;

          return result.kind !== 'refused' && result.kind !== 'failed';
        },
      );

      return { run, result: acted.result };
    },

    // Acts as you do for the job, and says which action it started.
    actForJob: (operation: string, input: object, onStarted: (actionID: ActionID) => void) =>
      testHost.capability(undefined, { cause: [job] }).actByName(operation, input, { onStarted }),

    // Asks to unlock, as work of the job.
    askUnlock: async (ref: string) => {
      asks.add('safe.unlock');

      const asked = await testHost
        .capability(undefined, { cause: [job] })
        .act('safe.unlock', { ref });

      invariant(asked.kind === 'asked', () => `the unlock ended ${JSON.stringify(asked)}`);

      return asked.actionID;
    },

    // What an action came to, once no send of it is under way.
    readEnded: (actionID: ActionID) =>
      waitFor(async () => {
        const answered = await you.act('kernel.result', { actionID });

        const ended = answered.kind === 'done' ? answered.value.result : null;

        invariant(ended !== null && ended.kind !== 'sending', 'the action ended');

        return ended;
      }),

    // The card that waits, as an approval of it names it.
    readApproval: () =>
      waitFor(async () => {
        const listed = await you.act('kernel.questions', { state: 'open' });

        const question = listed.kind === 'done' ? listed.value.at(-1) : undefined;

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

      return vault.runWithTapKey(read, tap.given, { actionID }, () => Promise.resolve(true));
    },

    // Keeps a secret under the lock of another, with whatever key the action holds.
    putUnder: (secret: PutSecret, lockWith: string, actionID?: ActionID) =>
      testHost.host.writePorts((wired) =>
        vault.entries.put(
          {
            wired,
            ...(actionID === undefined ? {} : { action: { id: actionID, widensAccess: false } }),
          },
          secret,
          lockWith,
        ),
      ),
    listKept: async () => {
      const list = await read((wired) => vault.entries.list({ wired }));

      return list.kept.map((kept) => ({ label: kept.label, keyID: kept.keyID }));
    },

    // Unlocks with whatever key the action holds.
    unlockAs: (actionID: ActionID, ref: string) =>
      testHost.host.writePorts((wired) =>
        vault.entries.unlock({ wired, action: { id: actionID, widensAccess: false } }, ref),
      ),
    endPasskey: async (passkeyID: string) => {
      live.delete(passkeyID);

      await testHost.host.writePorts((wired) => vault.passkeyHooks.onEnd(wired, passkeyID));
    },

    // Starts nixie again on the same store, set up another way where the test says so. What was only
    // in memory is gone.
    restart: async (vaultOptions?: LockHostOptions['vault']) => {
      const next = create(vaultOptions);

      running.testHost = await running.testHost.restart(
        [next.safe, next.vault.feature],
        next.services,
      );

      running.vault = next.vault;

      return running.testHost.capability();
    },

    // Starts nixie again on the same store with no vault in it, and nothing that seals a secret.
    restartWithoutVault: async () => {
      running.testHost = await running.testHost.restart(
        [],
        [secrets.create({ browsers: buildTestBrowsers(), alsoKnown })],
      );

      return running.testHost.capability();
    },
    readPasskeyNeeds: (passkeyID: string) =>
      read((wired) => running.vault.passkeyHooks.readNeeds(wired, passkeyID)),

    // Signs in as work of the job.
    askSignIn: async (refs: readonly string[]) => {
      const asked = await testHost
        .capability(undefined, { cause: [job] })
        .act('safe.sign-in', { refs: [...refs] });

      invariant(asked.kind === 'sending', asked.kind);

      return asked.actionID;
    },
    holdJob: () => testHost.write(safe, (tx) => tx.hold(job, 'limit')),
    releaseJob: () => testHost.write(safe, (tx) => tx.release(job, 'limit')),
    stopJob: () => testHost.write(safe, (tx) => tx.stopCause(job)),

    // How many events of the log a forget erased.
    countForgotten: () =>
      testHost.store.withReadTransaction(async (tx) => {
        const row = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select((eb) => eb.fn.countAll<number>().as('events'))
          .where('erased_why', '=', 'forget')
          .executeTakeFirstOrThrow();

        return row.events;
      }),

    // Leaves the store as a rebuild that skipped the locked secret does, until a start rebuilds it.
    skipLockedSecret: (ref: string) => seedSkippedLock(testHost.store, ref),

    markProjection: (name: string) => seedMarkedProjection(testHost.store, name),

    skipPair: () => seedSkippedPair(testHost.store),

    // How many secrets the store holds as locked.
    readLockedCount: async () => {
      const found = await testHost.store.withReadTransaction((tx) =>
        sql`select ref from secrets_secret_current where key_id is not null`.execute(
          EVENTS_OWNER.toTables(tx),
        ),
      );

      return found.rows.length;
    },

    // How many pages the vault keeps for whoever takes a stubborn form apart.
    countKeptPages: async () => {
      const found = await testHost.store.withReadTransaction((tx) =>
        sql`select page_id from vault_failed_fills`.execute(EVENTS_OWNER.toTables(tx)),
      );

      return found.rows.length;
    },

    // How many locks have their key in the store.
    readLockKeyCount: async () => {
      const found = await testHost.store.withReadTransaction((tx) =>
        sql`select lock_id from vault_locks`.execute(EVENTS_OWNER.toTables(tx)),
      );

      return found.rows.length;
    },

    // How many parts of the key pair the store holds.
    readPairRows: async () => {
      const [pairs, recovery, copies] = await testHost.store.withReadTransaction((tx) => {
        const db = EVENTS_OWNER.toTables(tx);

        return Promise.all([
          sql`select * from vault_lock_pair`.execute(db),
          sql`select * from vault_recovery_copy`.execute(db),
          sql`select * from vault_lock_copies`.execute(db),
        ]);
      });

      return {
        pairs: pairs.rows.length,
        recovery: recovery.rows.length,
        copies: copies.rows.length,
      };
    },

    // Every row of the store, and every payload that nixie can open.
    readEverything: () => readWritten(() => true),

    // The same, but for the payloads that keep the secrets themselves, sealed under nixie's own key.
    readOutsideSecrets: () => readWritten((kind) => !kind.startsWith('secrets.')),
  };
}

function formatCell(cell: unknown): string {
  return cell instanceof Uint8Array ? Buffer.from(cell).toString('utf8') : String(cell);
}
