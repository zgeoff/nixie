import { defineFeature } from '@heynixie/kernel';
import type {
  EventEnvelope,
  ReadTx,
  ScrubPayload,
  SealedSecret,
  Service,
  ServiceContext,
  WorkerContext,
} from '@heynixie/kernel';
import { makeTextScanner } from '../scan/make-text-scanner.ts';
import type { ScanOptions, SecretMatch } from '../scan/types.ts';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { createSealedSecret } from '../sealed/create-sealed-secret.ts';
import type { Unsealing } from '../sealed/types.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { parseSecretRef, secretsFor } from '../stored/secrets-for.ts';
import type { SecretRef, SecretsScope } from '../stored/types.ts';
import type { CardPart, SecretScrub } from '../types.ts';
import { createSecretDoor } from '../use/create-secret-door.ts';
import type { SecretDoor } from '../use/create-secret-door.ts';
import type { HeldUse, SecretUse } from '../use/types.ts';
import { SECRETS_SERVICE, attachUse, readAttachable } from './attach-use.ts';
import type { KeptSecret, PutSecret, PutTx, SecretHandle, SecretOptions } from './attach-use.ts';
import { RETRY_FIRST_MS, buildRetry } from './build-retry.ts';
import { canHoldSecret } from './can-hold-secret.ts';
import { collectSignInRenewals } from './collect-sign-in-renewals.ts';
import type { RenewalRetry, SignInRenewals } from './collect-sign-in-renewals.ts';
import { findCardPart } from './find-card-part.ts';
import { isNarrower } from './is-narrower.ts';
import { makePayloadScrubber } from './make-payload-scrubber.ts';
import { mergeOwnSites } from './merge-own-sites.ts';
import { readAllOwnSites, readOwnSites, writeOwnSites } from './own-sites.ts';
import type { OwnSites, SitesRead } from './own-sites.ts';
import { pickSites } from './pick-sites.ts';
import { readRepeatedType } from './read-repeated-type.ts';
import { readSignInAction } from './read-sign-in-action.ts';
import { SIGN_INS_MIGRATION } from './sign-ins-migration.ts';
import { SITES_KINDS, SITES_MIGRATION, SITES_PROJECTION } from './sites-projection.ts';
import type { RemovalOutcome, ServiceTables } from './sites-projection.ts';
import { toSecretUse } from './to-secret-use.ts';
import type { SealedFor } from './to-secret-use.ts';
import { waitForTellTimeout } from './wait-for-tell-timeout.ts';
import { writeSignInAction } from './write-sign-in-action.ts';

export interface SecretsOptions {
  // Each secret that the distribution read from a mounted file, such as its root key as text. It may
  // add one while nixie runs, such as a token that was replaced, and never takes one out. Nothing
  // stores them.
  readonly alsoKnown: ReadonlySet<string>;
}

// The plan's scrubText and the files service's scrubBytes cut out every secret nixie knows.
export interface SecretsService
  extends Service<typeof SECRETS_SERVICE>, Pick<SecretScrub, 'scrubText' | 'scrubBytes'> {
  // For the network and the browser, which take a sealed secret. No feature gets it.
  readonly unsealing: Unsealing;

  // For the plan's scrubPayload: cuts each secret in alsoKnown out of an event.
  readonly scrubPayload: ScrubPayload;

  // What secret a text holds, or null. Each value nixie knows counts, and with shapes the public
  // shapes of keys too. It names the rule, and never the text that matched.
  readonly scanText: (text: string, options: ScanOptions) => SecretMatch | null;

  // Whether an event's payload holds a secret, or may hold one, for whoever copies the log.
  readonly canHoldSecret: (event: Pick<EventEnvelope, 'clear' | 'kind'>) => boolean;
}

type ServiceScope = SecretsScope<typeof SECRETS_SERVICE, 'secret', ServiceTables>;

const REMOVE_EVERY_MS = 60_000;
const REMOVE_BACK_OFF_MS = 5000;

// The longest the renewal worker sleeps. Each round returns when the next sign-in is due.
const RENEW_LOOK_EVERY_MS = 60 * 60_000;

interface NewValue {
  readonly value: string;
  readonly label: string;
  readonly shortID?: string | null | undefined;
}

interface Running {
  readonly door: SecretDoor;
  readonly context: ServiceContext;
}

// The secrets service: it keeps every feature's secrets and hands out sealed secrets for them. Each
// feature reaches only its own, because the service names the holder in each ref and makes each
// sealed secret.
export function createSecrets(options: SecretsOptions): SecretsService {
  const scrub = createSecretScrub(options.alsoKnown);
  const stored = secretsFor<ServiceTables>()({ owner: SECRETS_SERVICE, type: 'secret', scrub });

  const sealed = new WeakMap<SealedSecret, SealedFor>();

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
    subjects: { secret: { shortIDPrefix: 'sec' } },
    migrations: [...stored.migrations, SITES_MIGRATION, SIGN_INS_MIGRATION],
  });

  const readSites = kit.readPort(readOwnSites);
  const findSignInAction = kit.readPort(readSignInAction);
  const noteSignInAction = kit.port(writeSignInAction);

  // Each withdrawn secret whose removal has not been written.
  const readRemoving = async (tx: ReadTx<ServiceScope>): Promise<readonly SecretRef[]> => {
    const withdrawn = await stored.listWithdrawn(tx);
    const written = await tx.db.selectFrom('secrets_removals').select('ref').execute();

    const done = new Set(written.map((row) => row.ref));

    return withdrawn.filter((ref) => !done.has(ref));
  };

  const listRemoving = kit.readPort(readRemoving);

  // The part of a card a secret is now, from the sites a page fill reads it by.
  const findSecretCardPart = (ref: string, own: SitesRead | undefined): CardPart | undefined => {
    const holder = holders.get(toHolderPrefix(ref));

    return findCardPart(pickSites(own, holder?.sites));
  };

  // Adds the kept value as a start would, once a put's sites are written. New sites may make it a
  // card's code, which takes a form of its own.
  const readKeptIntoScrub = kit.readPort(async (tx, ref: SecretRef) => {
    const own = await readOwnSites(tx, ref);

    await stored.readIntoScrub(tx, (each) => findSecretCardPart(each, own), ref);
  });

  const add = kit.port(async (tx, prefix: string, given: NewValue) => {
    const head = await stored.create(tx, given.value, {
      label: given.label,
      shortID: given.shortID,
      prefix,
    });

    return head.ref;
  });

  const writeSites = kit.port(async (tx, ref: SecretRef, given: OwnSites) => {
    // Before anything reads it, so an error can't repeat it.
    if (given.signIn?.clientSecret !== undefined) {
      scrub.add(given.signIn.clientSecret);
    }

    const kept = await readOwnSites(tx, ref);

    const next = mergeOwnSites(kept, given);

    await writeOwnSites(tx, ref, next);

    // What is on its way was allowed by the sites and the sign-in before.
    tx.afterCommit(() => {
      const door = getRunning().door;

      if (given.signIn === undefined) {
        door.cutRequests(ref, next.sites ?? null);
      } else {
        door.cut(ref);
      }
    });
  });

  const writeValue = kit.port(async (tx, ref: SecretRef, value: string | undefined) => {
    const base = await stored.readKeptVersion(tx, ref);

    if (base === null) {
      throw new SecretRefusedError('that secret is gone', { why: 'missing' });
    }

    if (value !== undefined) {
      await stored.replace(tx, ref, value, { base });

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
    withdrawn: await stored.listWithdrawn(tx),
    removing: await readRemoving(tx),
    removed: await tx.db.selectFrom('secrets_removals').select(['ref', 'outcome']).execute(),
    sites: await readAllOwnSites(tx),
  }));

  // Where a secret may go now, and its value when it is read. A removed one has no value to read.
  const readUse = async (target: SealedFor): Promise<SecretUse> => {
    const context = getRunning().context;

    const read = await context.read(async (tx) => ({
      own: await readSites(tx.wired, target.ref),
      signedInBy: await findSignInAction(tx.wired, target.ref),
    }));

    return toSecretUse(target, {
      ...read,
      source: stored.source(target.ref, (work) => context.read(work)),
      slot: stored.slot(target.ref, {
        read: (work) => context.read(work),
        write: (work) => context.write(work),
      }),
      openNetwork: context.openNetwork,
    });
  };

  const unseal = (secret: SealedSecret): HeldUse => {
    const found = sealed.get(secret);

    if (found === undefined) {
      throw new SecretRefusedError('nixie did not seal this secret');
    }

    return { ref: found.ref, readUse: () => readUse(found) };
  };

  const buildHandle = (prefix: string, own: SecretOptions): SecretHandle => {
    const parseOwnRef = (ref: string): SecretRef => {
      if (!ref.startsWith(prefix)) {
        throw new SecretRefusedError(`there is no such ${own.type}`);
      }

      return parseSecretRef(ref);
    };

    // Whether the new sites only take some of the present ones away.
    const readIsNarrower = async (tx: PutTx, ref: SecretRef, given: OwnSites): Promise<boolean> => {
      if (given.sites === undefined || given.signIn !== undefined) {
        return false;
      }

      const kept = await readSites(tx.wired, ref);

      const before = pickSites(kept, own.sites);

      return before !== null && isNarrower(given.sites, before);
    };

    const noteSignIn = async (tx: PutTx, ref: SecretRef, given: PutSecret): Promise<void> => {
      if (given.value === undefined && given.signIn === undefined) {
        return;
      }

      const present = tx.action?.id ?? null;

      const kept = await readSites(tx.wired, ref);

      const signIn = (kept.kind === 'own' ? kept.signIn : undefined) ?? own.signIn;

      const before = await findSignInAction(tx.wired, ref);

      // What covered the sign-in before says nothing of this one.
      if (signIn !== undefined && present !== before) {
        await noteSignInAction(tx.wired, ref, present);
      }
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

          await noteSignIn(tx, ref, given);
          await readKeptIntoScrub(tx.wired, ref);

          return ref;
        }

        const ref = parseOwnRef(given.ref);

        if (hasSites && tx.action?.widensAccess !== true) {
          const isAllowed = await readIsNarrower(tx, ref, given);

          if (!isAllowed) {
            throw new SecretRefusedError(
              `an action that changes where a ${own.type} may go says that it widens access`,
            );
          }
        }

        await writeValue(tx.wired, ref, given.value);

        if (hasSites) {
          await writeSites(tx.wired, ref, given);
        }

        await noteSignIn(tx, ref, given);

        if (given.value !== undefined || given.sites !== undefined) {
          await readKeptIntoScrub(tx.wired, ref);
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
          (head) => head.ref.startsWith(prefix) && !all.withdrawn.includes(head.ref),
        );

        return {
          kept: kept.map((head): KeptSecret => {
            const sites = pickSites(all.sites.get(head.ref), own.sites);

            return {
              ref: head.ref,
              label: head.label,
              sites,
              isEnded: head.isEnded,
              isTooShortToScrub: head.isTooShortToScrub && findCardPart(sites) !== 'security-code',
              trouble: getRunning().door.getTrouble(head.ref),
            };
          }),
          removed: [
            ...all.removing.map((ref) => ({ ref, outcome: 'pending' as const })),
            ...all.removed,
          ].filter((entry) => entry.ref.startsWith(prefix)),
        };
      },
      seal: (ref) => {
        const secret = createSealedSecret();

        sealed.set(secret, { ref: parseOwnRef(ref), options: own });

        return secret;
      },
    };
  };

  const tellProvider = async (
    ref: SecretRef,
    own: SecretOptions,
    signal: AbortSignal,
  ): Promise<RemovalOutcome> => {
    const running = getRunning();

    // Its sites and sign-in can't be read, so a provider may still hold it, and nobody can be told.
    const use = await readUse({ ref, options: own }).catch(() => null);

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

  // Tells the provider of each removed secret, then erases it. A crash between the two tells it
  // twice, which changes nothing. A secret whose feature is gone has nobody to tell, so it is only
  // erased. A removal that fails is tried again next round, after the ones behind it.
  const removeSecrets = kit.worker({
    name: 'remove-secrets',
    everyMs: REMOVE_EVERY_MS,
    backOffMs: REMOVE_BACK_OFF_MS,

    // A remove commits its withdrawal on the secret's subject, and the provider is told soon after.
    wakesOn: { subjectTypes: ['secrets.secret'] },
    work: async (context) => {
      const refs = await context.read((tx) => listRemoving(tx.wired));

      const failed: unknown[] = [];

      for (const ref of refs) {
        if (context.closing.aborted) {
          break;
        }

        const own = holders.get(toHolderPrefix(ref));

        const late = new AbortController();

        const signal = AbortSignal.any([context.signal, late.signal]);

        const outcome =
          own === undefined
            ? 'not-attempted'
            : await Promise.race([
                tellProvider(ref, own, signal).catch(() => 'unknown' as const),
                waitForTellTimeout(getRunning().context.clock, signal),
              ]);

        late.abort();

        // nixie is stopping, so the next start tells the provider again.
        if (context.signal.aborted) {
          return;
        }

        try {
          await context.write((tx) => writeRemoved(tx.wired, ref, outcome));
        } catch (error) {
          failed.push(error);
        }
      }

      if (failed.length > 0) {
        throw new AggregateError(failed, `${failed.length} removals could not be written`);
      }
    },
  });

  const listSignIns = kit.readPort(async (tx) => ({
    kept: await stored.listRenewedAt(tx),
    sites: await readAllOwnSites(tx),
  }));

  // In memory, as v1 kept it: a restart tries each failed renewal again at once.
  const retries = new Map<string, RenewalRetry>();

  const readDueSignIns = async (context: WorkerContext<ServiceScope>): Promise<SignInRenewals> => {
    const found = await context.read((tx) => listSignIns(tx.wired));

    const nowMs = getRunning().context.clock.now();

    return collectSignInRenewals({ ...found, holders, retries, nowMs });
  };

  // Renews each sign-in that nobody used for 7 days, as v1 did, so a provider that drops an idle
  // refresh token keeps this one. A busy or broken provider never ends a sign-in: its renewal is
  // tried again after a back-off. A failure that is no refusal is reported once the round ends.
  const renewSignIns = kit.worker({
    name: 'renew-sign-ins',
    everyMs: RENEW_LOOK_EVERY_MS,
    backOffMs: RETRY_FIRST_MS,
    work: async (context) => {
      const first = await readDueSignIns(context);

      if (first.due.length === 0) {
        return { nextAtMs: first.nextAtMs };
      }

      const failed: unknown[] = [];

      for (const signIn of first.due) {
        if (context.closing.aborted) {
          break;
        }

        try {
          const use = await readUse(signIn);

          await getRunning().door.renew(use);

          retries.delete(signIn.ref);
        } catch (error) {
          const nowMs = getRunning().context.clock.now();

          retries.set(signIn.ref, buildRetry(retries.get(signIn.ref), nowMs));

          if (!(error instanceof SecretRefusedError)) {
            failed.push(error);
          }
        }
      }

      if (failed.length > 0) {
        throw new AggregateError(failed, `${failed.length} sign-ins could not be renewed`);
      }

      const after = await readDueSignIns(context);

      return { nextAtMs: after.nextAtMs };
    },
  });

  const readEveryOwnSites = kit.readPort(readAllOwnSites);

  // Every client secret that the service seals itself, so it is scrubbed from texts like any other.
  const readSignIns = kit.readPort(async (tx) => {
    const all = await readAllOwnSites(tx);

    for (const own of all.values()) {
      if (own.kind === 'own' && own.signIn?.clientSecret !== undefined) {
        scrub.add(own.signIn.clientSecret);
      }
    }
  });

  return {
    key: SECRETS_SERVICE,
    owner: kit.feature({
      operations: {},
      workers: [removeSecrets, renewSignIns],
      projections: [kit.projection(stored.projection), kit.projection(SITES_PROJECTION)],
    }),
    check: readRepeatedType,
    scrubText: scrub.scrubText,
    scrubPayload: makePayloadScrubber(options.alsoKnown),
    scrubBytes: scrub.scrubBytes,
    scanText: makeTextScanner(scrub),
    canHoldSecret,
    unsealing: {
      fetch: (secret, url, init, out) => getRunning().door.fetch(unseal(secret), url, init, out),
      connect: (secret, url, request, out) =>
        getRunning().door.connect(unseal(secret), url, request, out),
      fillPage: async (request, browser) => {
        const fields = request.fields.map((field) => ({
          control: field.control,
          held: unseal(field.secret),
        }));

        const text = await getRunning().door.fillPage({ ...request, fields }, browser);

        return text;
      },
      pageChecks: {
        findRequestRefusal: (request) => getRunning().door.pageChecks.findRequestRefusal(request),
        findTabRefusal: (tab) => getRunning().door.pageChecks.findTabRefusal(tab),
      },
    },
    start: (uses, context) => {
      const door = createSecretDoor({ clock: context.clock, scrub });

      const readKnown = async () => {
        await context.read(async (tx) => {
          const sites = await readEveryOwnSites(tx.wired);

          await stored.readIntoScrub(tx, (ref) => findSecretCardPart(ref, sites.get(ref)));

          await readSignIns(tx.wired);
        });

        scrub.prepare();
      };

      state.running = { door, context };

      const releases = uses.map((installed) => {
        const use = readAttachable(installed)[attachUse];
        const prefix = `${installed.feature}/${use.options.type}/`;

        holders.set(prefix, use.options);

        return use.attach(buildHandle(prefix, use.options));
      });

      // After every holder is known, so a secret with no sites of its own takes its holder's.
      const known = readKnown();

      return {
        works: ['secrets.renew', 'secrets.revoke'],
        ready: known,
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

// The start of a ref that names its feature and type, as each holder is kept by.
function toHolderPrefix(ref: string): string {
  return ref.slice(0, ref.lastIndexOf('/') + 1);
}
