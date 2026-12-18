import { defineFeature } from '@heynixie/kernel';
import type { InstalledUse, Service, ServiceContext, WiredRead } from '@heynixie/kernel';
import { parseBinding } from '../binding/parse-binding.ts';
import { createSecretKey } from '../keys/create-secret-key.ts';
import type { SecretKey } from '../keys/create-secret-key.ts';
import type { SecretKeys } from '../keys/types.ts';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { parseSecretRef, secretsFor } from '../stored/secrets-for.ts';
import type { SecretRef } from '../stored/types.ts';
import type { HttpSend } from '../types.ts';
import type { Tap } from '../use/create-held-keys.ts';
import { createSecretDoor } from '../use/create-secret-door.ts';
import type { SecretDoor } from '../use/create-secret-door.ts';
import type { SecretUse } from '../use/types.ts';
import { SECRETS_SERVICE, attachKey, readAttachable } from './attach-key.ts';
import type { DefaultSignIn, SecretHandle, SecretOptions, SignIn } from './attach-key.ts';
import { readOwnSites, writeOwnSites } from './own-sites.ts';
import type { OwnSites } from './own-sites.ts';
import { SITES_KINDS, SITES_MIGRATION, SITES_PROJECTION } from './sites-projection.ts';
import type { RemovalOutcome, ServiceTables } from './sites-projection.ts';

export interface SecretsOptions {
  // What a renewal leaves through, and the last word to a provider. The network adapter's, which
  // connects only to the address it checked.
  readonly send: HttpSend;

  // The shortest value that is cut out of texts. 8 when left out.
  readonly minChars?: number;
}

export interface SecretsService extends Service<typeof SECRETS_SERVICE> {
  // For the adapters that take keys. No feature gets it.
  readonly keys: SecretKeys;

  // For the plan's scrubText: cuts every secret nixie knows.
  readonly scrubText: (text: string) => string;

  // The web surface answers a question through this when a passkey tap came with it. The answer says
  // whether it approved the action, and the tap is good for nothing when it didn't.
  readonly answerWithTap: (tap: Tap, answer: () => Promise<boolean>) => Promise<boolean>;
}

const MIN_CHARS = 8;
const REMOVE_EVERY_MS = 60_000;
const REMOVE_BACK_OFF_MS = 5000;

interface NewValue {
  readonly value: string;
  readonly label: string;
}

// What a key is for. The options are its feature's, for what the secret has none of its own.
interface Lent {
  readonly ref: SecretRef;
  readonly options: SecretOptions;
}

interface Running {
  readonly door: SecretDoor;
  readonly context: ServiceContext;

  // every kept value is known by then, so an answer that echoes another is cut too
  readonly known: Promise<void>;
}

// The secrets service: it keeps every feature's secrets and lends keys to them. Each feature reaches
// only its own, because the service names the holder in each ref and makes each key.
export function secrets(options: SecretsOptions): SecretsService {
  const scrub = createSecretScrub({ minChars: options.minChars ?? MIN_CHARS });
  const stored = secretsFor<ServiceTables>()({ owner: SECRETS_SERVICE, type: 'secret', scrub });

  const lent = new WeakMap<SecretKey, Lent>();

  // By the start of each ref, which names the feature and the type.
  const holders = new Map<string, SecretOptions>();

  const state: { running: Running | null } = { running: null };

  const getRunning = (): Running => {
    if (state.running === null) {
      throw new Error('the secrets service is not running');
    }

    return state.running;
  };

  const kit = defineFeature<ServiceTables>()({
    name: SECRETS_SERVICE,
    subjects: { secret: {} },
    migrations: [...stored.migrations, SITES_MIGRATION],
  });

  const readSites = kit.readPort(readOwnSites);
  const listRemoving = kit.readPort(stored.listWithdrawn);

  const add = kit.port(async (tx, prefix: string, given: NewValue) => {
    const head = await stored.create(tx, given.value, { label: given.label, prefix });

    return head.ref;
  });

  const writeSites = kit.port(async (tx, ref: SecretRef, given: OwnSites) => {
    const own = await readOwnSites(tx, ref);

    const before: OwnSites = own.kind === 'own' ? { ...own } : {};
    const sites = given.sites ?? before.sites;
    const signIn = given.signIn ?? before.signIn;

    if (signIn?.clientSecret !== undefined) {
      scrub.add(signIn.clientSecret);
    }

    await writeOwnSites(tx, ref, {
      ...(sites === undefined ? {} : { sites: parseBinding(sites) }),
      ...(signIn === undefined ? {} : { signIn }),
    });
  });

  const writeValue = kit.port(async (tx, ref: SecretRef, value: string | undefined) => {
    const heads = await stored.list(tx);
    const removing = await stored.listWithdrawn(tx);

    const base = removing.includes(ref) ? undefined : heads.find((head) => head.ref === ref);

    if (base === undefined) {
      throw new SecretRefusedError('that secret is gone');
    }

    if (value !== undefined) {
      await stored.replace(tx, ref, value, { base: base.version });

      // A live token came from the value before.
      tx.afterCommit(() => {
        getRunning().door.cut(ref);
      });
    }
  });

  const writeRemoval = kit.port(async (tx, ref: SecretRef) => {
    const withdrawn = await stored.withdraw(tx, ref);

    if (withdrawn.kind !== 'applied') {
      return false;
    }

    tx.afterCommit(() => {
      getRunning().door.cut(ref);
    });

    return true;
  });

  // The last step, with what the provider answered, in one commit.
  const writeRemoved = kit.port(async (tx, ref: SecretRef, outcome: RemovalOutcome) => {
    const row = await tx.db
      .selectFrom('secrets_sites')
      .select('subject_id')
      .where('ref', '=', ref)
      .executeTakeFirst();

    await stored.erase(tx, ref);

    if (row !== undefined) {
      await tx.forget({ type: 'secrets.secret', id: row.subject_id });
    }

    await tx.append({
      kind: SITES_KINDS.removed,
      subject: tx.newSubject('secrets.secret'),
      clear: { ref, outcome },
    });
  });

  const listAll = kit.readPort(async (tx) => ({
    heads: await stored.list(tx),
    removing: await stored.listWithdrawn(tx),
    removed: await tx.db.selectFrom('secrets_removals').select(['ref', 'outcome']).execute(),
  }));

  // Where a secret may go now, and its value when it is read. A removed one has no value to read.
  const readUse = async (key: Lent): Promise<SecretUse> => {
    const context = getRunning().context;

    const own = await context.read((tx) => readSites(tx.wired, key.ref));

    const binding = (own.kind === 'own' ? own.sites : undefined) ?? key.options.sites;
    const ownSignIn = own.kind === 'own' ? own.signIn : undefined;
    const signIn = ownSignIn === undefined ? key.options.signIn : toDefaultSignIn(ownSignIn);

    if (own.kind === 'lost' || binding === undefined) {
      throw new SecretRefusedError("nixie can't tell where this secret may go, so it goes nowhere");
    }

    return {
      ref: key.ref,
      source: stored.source(key.ref, (work) => context.read(work)),
      binding,
      ...(signIn === undefined
        ? {}
        : {
            grant: {
              ...signIn,
              slot: stored.slot(key.ref, {
                read: (work) => context.read(work),
                write: (work) => context.write(work),
              }),
            },
          }),
    };
  };

  const redeem = async (key: SecretKey): Promise<SecretUse> => {
    const found = lent.get(key);

    if (found === undefined) {
      throw new SecretRefusedError('nixie did not make this key');
    }

    await getRunning().known;

    return readUse(found);
  };

  const buildHandle = (prefix: string, own: SecretOptions): SecretHandle => {
    const parseOwnRef = (ref: string): SecretRef => {
      if (!ref.startsWith(prefix)) {
        throw new SecretRefusedError(`there is no such ${own.type}`);
      }

      return parseSecretRef(ref);
    };

    const readSitesOf = async (wired: WiredRead, ref: SecretRef) => {
      const read = await readSites(wired, ref);

      return read.kind === 'lost'
        ? null
        : ((read.kind === 'own' ? read.sites : undefined) ?? own.sites ?? null);
    };

    return {
      put: async (tx, given) => {
        const hasSites = given.sites !== undefined || given.signIn !== undefined;

        if (given.ref === undefined) {
          if (given.sites === undefined && own.sites === undefined) {
            throw new SecretRefusedError(`say where this ${own.type} may go`);
          }

          const ref = await add(tx.wired, prefix, given);

          if (hasSites) {
            await writeSites(tx.wired, ref, given);
          }

          return ref;
        }

        if (hasSites && tx.action?.widensAccess !== true) {
          throw new SecretRefusedError(
            `an action that changes where a ${own.type} may go says that it widens access`,
          );
        }

        const ref = parseOwnRef(given.ref);

        await writeValue(tx.wired, ref, given.value);

        if (hasSites) {
          await writeSites(tx.wired, ref, given);
        }

        return ref;
      },
      remove: (tx, ref) =>
        ref.startsWith(prefix)
          ? writeRemoval(tx.wired, parseSecretRef(ref))
          : Promise.resolve(false),
      list: async (tx) => {
        const all = await listAll(tx.wired);

        const kept = all.heads.filter(
          (head) => head.ref.startsWith(prefix) && !all.removing.includes(head.ref),
        );

        return {
          kept: await Promise.all(
            kept.map(async (head) => ({
              ref: head.ref,
              label: head.label,
              sites: await readSitesOf(tx.wired, head.ref),
              isEnded: head.isEnded,
            })),
          ),
          removed: [
            ...all.removing.map((ref) => ({ ref, outcome: 'pending' as const })),
            ...all.removed,
          ].filter((entry) => entry.ref.startsWith(prefix)),
        };
      },
      key: (ref) => {
        const key = createSecretKey();

        lent.set(key, { ref: parseOwnRef(ref), options: own });

        return key;
      },
    };
  };

  const tellProvider = async (
    ref: SecretRef,
    own: SecretOptions,
    signal: AbortSignal,
  ): Promise<RemovalOutcome> => {
    const running = getRunning();

    await running.known;

    const use = await readUse({ ref, options: own }).catch((error: unknown) => {
      if (error instanceof SecretRefusedError) {
        return null;
      }

      throw error;
    });

    // Its sites and sign-in can't be read, so a provider may still hold it, and nobody can be told.
    if (use === null) {
      return 'unknown';
    }

    if (use.grant?.revokeURL === undefined) {
      return 'not-attempted';
    }

    const last = stored.lastSource(ref, (work) => running.context.read(work));

    const told = await running.door.revoke(use, last, signal);

    return told === 'ended' ? 'confirmed' : told;
  };

  // Tells the provider of each removed secret, then erases it. A crash between the two tells it twice,
  // which changes nothing. A secret whose feature is gone has nobody to tell, so it is only erased.
  const removeSecrets = kit.worker({
    name: 'remove-secrets',
    everyMs: REMOVE_EVERY_MS,
    backOffMs: REMOVE_BACK_OFF_MS,
    wakesOnCommit: true,
    work: async (context) => {
      const refs = await context.read((tx) => listRemoving(tx.wired));

      for (const ref of refs) {
        const own = holders.get(ref.slice(0, ref.lastIndexOf('/') + 1));

        const late = new AbortController();

        const signal = AbortSignal.any([context.signal, late.signal]);

        const outcome =
          own === undefined
            ? 'not-attempted'
            : await Promise.race([
                tellProvider(ref, own, signal),
                waitForTimeout(getRunning().context, signal),
              ]);

        late.abort();

        // nixie is stopping, so the next start tells the provider again.
        if (context.signal.aborted) {
          return;
        }

        await context.write((tx) => writeRemoved(tx.wired, ref, outcome));
      }
    },
  });

  // Every client secret that the service seals itself, so it is cut from texts like any other.
  const readSignIns = kit.readPort(async (tx) => {
    const rows = await tx.db.selectFrom('secrets_sites').select('ref').execute();

    for (const row of rows) {
      const own = await readOwnSites(tx, parseSecretRef(row.ref));

      if (own.kind === 'own' && own.signIn?.clientSecret !== undefined) {
        scrub.add(own.signIn.clientSecret);
      }
    }
  });

  return {
    key: SECRETS_SERVICE,
    owner: kit.feature({
      operations: {},
      workers: [removeSecrets],
      projections: [kit.projection(stored.projection), kit.projection(SITES_PROJECTION)],
    }),
    check: readRepeatedType,
    scrubText: scrub.scrubText,
    answerWithTap: (tap, answer) => getRunning().door.answerWithTap(tap, answer),
    keys: {
      fetch: async (key, url, init, send) => {
        const use = await redeem(key);

        return getRunning().door.fetch(use, url, init, send);
      },
      connect: async (key, url, request, connect) => {
        const use = await redeem(key);

        return getRunning().door.connect(use, url, request, connect);
      },
      fillPage: async (request, browser) => {
        const fields = await Promise.all(
          request.fields.map(async (field) => ({
            control: field.control,
            use: await redeem(field.key),
          })),
        );

        const door = getRunning().door;

        return door.fillPage({ ...request, fields }, browser);
      },
      pageChecks: {
        findRequestRefusal: (request) => getRunning().door.pageChecks.findRequestRefusal(request),
        findTabRefusal: (tab) => getRunning().door.pageChecks.findTabRefusal(tab),
      },
    },
    start: (uses, context) => {
      const door = createSecretDoor({
        network: { fetch: options.send },
        clock: context.clock,
        scrub,
      });

      const known = context.read(async (tx) => {
        await stored.readIntoScrub(tx);

        await readSignIns(tx.wired);
      });

      // Each use waits for it and fails with it, so a failure here is not lost.
      void Promise.allSettled([known]);
      state.running = { door, context, known };

      const releases = uses.map((installed) => {
        const use = readAttachable(installed)[attachKey];
        const prefix = `${installed.feature}/${use.options.type}/`;

        holders.set(prefix, use.options);

        return use.attach(buildHandle(prefix, use.options));
      });

      return {
        stop: () => {
          for (const release of releases) {
            release();
          }

          holders.clear();

          state.running = null;

          return Promise.resolve([]);
        },
      };
    },
  };
}

function toDefaultSignIn(own: SignIn): DefaultSignIn {
  const { clientSecret, ...signIn } = own;

  return clientSecret === undefined
    ? signIn
    : {
        ...signIn,
        clientSecret: { read: () => Promise.resolve({ kind: 'present', value: clientSecret }) },
      };
}

// How long a provider has to answer that it ended a secret.
const TELL_TIMEOUT_MS = 30_000;

async function waitForTimeout(context: ServiceContext, signal: AbortSignal): Promise<'unknown'> {
  await context.clock.sleep(TELL_TIMEOUT_MS, signal);

  return 'unknown';
}

function readRepeatedType(uses: readonly InstalledUse[]): string | null {
  const names = uses.map(
    (installed) => `${installed.feature}/${readAttachable(installed)[attachKey].options.type}`,
  );

  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  return repeated === undefined ? null : `two uses are named ${repeated}; give each its own type`;
}
