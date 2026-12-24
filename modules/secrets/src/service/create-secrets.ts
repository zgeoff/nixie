import { checkAttempt, defineFeature } from '@heynixie/kernel';
import type { ReadTx, SealedSecret } from '@heynixie/kernel';
import { createLocks } from '../lock/create-locks.ts';
import { LOCKS_MIGRATION, LOCKS_PROJECTION } from '../lock/locks-projection.ts';
import { makeTextScanner } from '../scan/make-text-scanner.ts';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { isTooShortToScrub } from '../scrub/is-too-short-to-scrub.ts';
import { createSealedSecret } from '../sealed/create-sealed-secret.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { createSignIns } from '../sign-in/create-sign-ins.ts';
import { findSharedGrant } from '../sign-in/find-shared-grant.ts';
import { PENDING_SIGN_INS_MIGRATION } from '../sign-in/pending-sign-ins-migration.ts';
import { PENDING_SIGN_INS_PROJECTION } from '../sign-in/pending-sign-ins-projection.ts';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { SignInHooks } from '../sign-in/types.ts';
import { parseSecretRef, secretsFor } from '../stored/secrets-for.ts';
import type { SecretRef } from '../stored/types.ts';
import type { CardPart } from '../types.ts';
import { createSecretDoor } from '../use/create-secret-door.ts';
import type { ClientRead, HeldUse, SecretUse } from '../use/types.ts';
import { SECRETS_SERVICE, attachUse, readAttachable } from './attach-use.ts';
import type { AttachedHandle, KeptSecret, PutSecret, PutTx, SecretOptions } from './attach-use.ts';
import { canHoldSecret } from './can-hold-secret.ts';
import { createRemovals } from './create-removals.ts';
import { createRenewals } from './create-renewals.ts';
import { createTroubleNotes } from './create-trouble-notes.ts';
import { createValueWrites } from './create-value-writes.ts';
import { findCardPart } from './find-card-part.ts';
import { isNarrower } from './is-narrower.ts';
import { isWithinKept } from './is-within-kept.ts';
import { listClientOrigins } from './list-client-origins.ts';
import { makePayloadScrubber } from './make-payload-scrubber.ts';
import { mergeOwnSites } from './merge-own-sites.ts';
import { readAllOwnSites, readOwnSites, writeOwnSites } from './own-sites.ts';
import type { OwnSites, SitesRead } from './own-sites.ts';
import { parseSignIn } from './parse-sign-in.ts';
import { pickSites } from './pick-sites.ts';
import { readBrowserSignIn } from './read-browser-sign-in.ts';
import { readRepeatedType } from './read-repeated-type.ts';
import { readSignInAction } from './read-sign-in-action.ts';
import type { Running } from './service-parts.ts';
import { SIGN_INS_MIGRATION } from './sign-ins-migration.ts';
import { SITES_MIGRATION, SITES_PROJECTION } from './sites-projection.ts';
import type { ServiceTables } from './sites-projection.ts';
import { toHolderPrefix } from './to-holder-prefix.ts';
import { toSecretUse } from './to-secret-use.ts';
import type { SealedFor } from './to-secret-use.ts';
import type { SecretsOptions, SecretsService } from './types.ts';
import { writeSignInAction } from './write-sign-in-action.ts';

// The secrets service: it keeps every feature's secrets and hands out sealed secrets for them. Each
// feature reaches only its own, because the service names the holder in each ref and makes each
// sealed secret.
export function createSecrets(options: SecretsOptions): SecretsService {
  const scrub = createSecretScrub(options.alsoKnown);
  const stored = secretsFor<ServiceTables>()({ owner: SECRETS_SERVICE, type: 'secret', scrub });

  const sealed = new WeakMap<SealedSecret, HeldUse>();

  // By the start of each ref, which names the feature and the type.
  const holders = new Map<string, SecretOptions>();
  const hooks = new Map<string, SignInHooks>();

  const state: { running: Running | null } = { running: null };

  const getRunning = (): Running => {
    if (state.running === null) {
      throw new Error('the secrets service is not running');
    }

    return state.running;
  };

  const kit = defineFeature<ServiceTables>()({
    name: SECRETS_SERVICE,
    subjects: {
      secret: { shortIDPrefix: 'sec' },
      'sign-in': { shortIDPrefix: 'sgi' },

      // Only secrets decides when a part of the lock may go, or what is locked would open no more.
      lock: { shortIDPrefix: 'lck', neverForgotten: true },
    },
    migrations: [
      ...stored.migrations,
      SITES_MIGRATION,
      SIGN_INS_MIGRATION,
      PENDING_SIGN_INS_MIGRATION,
      stored.locksMigration,
      LOCKS_MIGRATION,
    ],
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

  const locks = createLocks({
    kit,
    stored,
    options: options.locks ?? null,
    getContext: () => getRunning().context,
    isRevealable: (ref) => holders.get(toHolderPrefix(ref))?.isRevealable === true,
  });

  const values = createValueWrites({
    kit,
    stored,
    scrub,
    locks,
    getRunning,
    findSites: (ref, own) => pickSites(own, holders.get(toHolderPrefix(ref))?.sites),
    readKeptIntoScrub,
  });

  const readVersion = kit.readPort((tx, ref: SecretRef) => stored.readKeptVersion(tx, ref));

  const writeSites = kit.port(async (tx, ref: SecretRef, given: OwnSites) => {
    // Before anything reads it, so an error can't repeat it.
    if (given.signIn?.clientSecret !== undefined) {
      scrub.add(given.signIn.clientSecret);
    }

    const kept = await readOwnSites(tx, ref);

    const next = mergeOwnSites(kept, given);

    await writeOwnSites(tx, ref, next, kept);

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

  const listAll = kit.readPort(async (tx) => ({
    heads: await stored.list(tx),
    withdrawn: await stored.listWithdrawn(tx),
    removing: await readRemoving(tx),
    removed: await tx.db.selectFrom('secrets_removals').select(['ref', 'outcome']).execute(),
    sites: await readAllOwnSites(tx),
  }));

  const readGrants = kit.readPort(async (tx) => ({
    kept: await stored.listRenewedAt(tx),
    removing: await readRemoving(tx),
    sites: await readAllOwnSites(tx),
  }));

  // The secret that a sign-in names as its client's. One that may go anywhere but a token site reads
  // as one that no site may have.
  const readClient = kit.readPort(async (tx, ref: string): Promise<ClientRead> => {
    const own = await readOwnSites(tx, parseSecretRef(ref));

    const sites = pickSites(own, holders.get(toHolderPrefix(ref))?.sites);

    const read = await stored.readValue(tx, parseSecretRef(ref));

    return read.kind === 'present'
      ? { ...read, origins: sites === null ? [] : listClientOrigins(sites) }
      : { kind: 'missing' };
  });

  const troubles = createTroubleNotes({ kit, stored, hooks, getRunning });

  // Where a secret may go now, and its value when it is read. A removed one has no value to read.
  const readUse = async (target: SealedFor): Promise<SecretUse> => {
    const context = getRunning().context;

    const read = await context.read(async (tx) => {
      const own = await readSites(tx.wired, target.ref);

      return {
        own,
        signedInBy: await findSignInAction(tx.wired, target.ref),
      };
    });

    const signIn = read.own.kind === 'own' ? read.own.signIn : undefined;
    const clientRef = signIn?.clientRef;

    return toSecretUse(target, {
      ...read,
      client:
        clientRef === undefined
          ? null
          : { read: () => context.read((tx) => readClient(tx.wired, clientRef)) },
      source: stored.source(target.ref, (work) => context.read(work)),
      slot: stored.slot(target.ref, {
        read: (work) => context.read(work),
        write: (work) =>
          context.write(async (tx) => {
            const written = await work(tx);

            await troubles.noteRenewed(tx.wired, target.ref);

            return written;
          }),
      }),
      noteFailing: (reason) =>
        context.write((tx) => troubles.noteFailing(tx.wired, target.ref, reason)),
      readIsShared: async () => {
        if (signIn?.account === undefined) {
          return false;
        }

        const grants = await context.read((tx) => readGrants(tx.wired));

        return findSharedGrant(grants, signIn, target.ref) !== null;
      },
      openNetwork: context.openNetwork,
    });
  };

  const seal = (held: HeldUse): SealedSecret => {
    const secret = createSealedSecret();

    sealed.set(secret, held);

    return secret;
  };

  const unseal = (secret: SealedSecret): HeldUse => {
    const found = sealed.get(secret);

    if (found === undefined) {
      throw new SecretRefusedError('nixie did not seal this secret');
    }

    return found;
  };

  const buildHandle = (prefix: string, own: SecretOptions): AttachedHandle => {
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

    // A card's code is scrubbed at any length.
    const readIsTooShort = async (
      tx: PutTx,
      ref: SecretRef,
      value: string,
    ): Promise<boolean | null> => {
      const lockID = await values.readLockID(tx.wired, ref);
      const kept = await readSites(tx.wired, ref);

      return lockID === null
        ? isTooShortToScrub(value, findCardPart(pickSites(kept, own.sites)))
        : null;
    };

    const noteSignIn = async (tx: PutTx, ref: SecretRef, given: PutSecret): Promise<void> => {
      if (given.value === undefined && given.signIn === undefined) {
        return;
      }

      const present = given.signedInBy ?? tx.action?.id ?? null;

      const kept = await readSites(tx.wired, ref);

      const signIn = (kept.kind === 'own' ? kept.signIn : undefined) ?? own.signIn;

      const before = await findSignInAction(tx.wired, ref);

      // What covered the sign-in before says nothing of this one.
      if (signIn !== undefined && present !== before) {
        await noteSignInAction(tx.wired, ref, present);
      }
    };

    return {
      begin: (tx, asked) => signIns.begin(prefix, tx, asked),
      put: async (tx, asked) => {
        const given =
          asked.signIn === undefined ? asked : { ...asked, signIn: parseSignIn(asked.signIn) };

        const hasSites = given.sites !== undefined || given.signIn !== undefined;

        if (given.ref === undefined) {
          if (given.sites === undefined && own.sites === undefined) {
            throw new SecretRefusedError(`say where this ${own.type} may go`);
          }

          const ref = await values.add(tx.wired, prefix, {
            ...given,
            lockWith: given.lockWith === undefined ? undefined : parseOwnRef(given.lockWith),
            actionID: tx.action?.id,
          });

          if (hasSites) {
            await writeSites(tx.wired, ref, given);
          }

          await noteSignIn(tx, ref, given);
          await readKeptIntoScrub(tx.wired, ref);

          const isTooShort = await readIsTooShort(tx, ref, given.value);

          return { ref, isTooShortToScrub: isTooShort };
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

        await values.write(tx.wired, ref, given.value, tx.action?.id);

        if (hasSites) {
          await writeSites(tx.wired, ref, given);
        }

        await noteSignIn(tx, ref, given);

        if (given.value !== undefined || given.sites !== undefined) {
          await readKeptIntoScrub(tx.wired, ref);
        }

        return {
          ref,
          isTooShortToScrub:
            given.value === undefined ? false : await readIsTooShort(tx, ref, given.value),
        };
      },
      lock: (tx, refs) =>
        values.lock(
          tx.wired,
          [...new Set(refs)].map((ref) => parseOwnRef(ref)),
        ),
      unlock: (tx, ref) => values.unlock(tx.wired, parseOwnRef(ref), tx.action?.id),
      remove: (tx, ref) =>
        ref.startsWith(prefix)
          ? values.remove(tx.wired, parseSecretRef(ref))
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
              isTooShortToScrub:
                head.isTooShortToScrub === null
                  ? null
                  : head.isTooShortToScrub && findCardPart(sites) !== 'security-code',
              fingerprint: head.fingerprint,
              lockID: head.lockID,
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
        const target = { ref: parseOwnRef(ref), options: own };

        return seal({ ref: target.ref, readUse: () => readUse(target) });
      },
    };
  };

  const parts = { kit, stored, holders, getRunning, readUse };
  const removals = createRemovals({ ...parts, readRemoving });

  const signIns = createSignIns({
    kit,
    scrub,
    browsers: options.browsers ?? null,
    getContext: () => getRunning().context,
    findHooks: (holder) => hooks.get(holder),
    findClientRef: (holder, secret) => {
      const ref = sealed.get(secret)?.ref;
      const feature = holder.slice(0, holder.indexOf('/') + 1);

      return ref?.startsWith(feature) === true ? ref : null;
    },
    readClient,
    readGrants,
    checkReplace: async (tx, holder, ref, next) => {
      const kept = ref.startsWith(holder) ? await readSites(tx.wired, parseSecretRef(ref)) : null;
      const version = kept === null ? null : await readVersion(tx.wired, parseSecretRef(ref));

      if (kept === null || version === null) {
        throw new SecretRefusedError('the sign-in to renew is gone', { why: 'missing' });
      }

      if (!isWithinKept(next, kept) && !tx.action.widensAccess) {
        throw new SecretRefusedError(
          'an action that changes where a sign-in may go says that it widens access',
        );
      }
    },
    keep: async (wired, holder, token) => {
      const ref =
        token.replaces === undefined
          ? await values.add(wired, holder, { value: token.value, label: token.label })
          : parseSecretRef(token.replaces);

      if (token.replaces !== undefined) {
        await values.write(wired, ref, token.value);
      }

      await writeSites(wired, ref, { sites: token.sites, signIn: token.signIn });
      await noteSignInAction(wired, ref, token.actionID);
      await readKeptIntoScrub(wired, ref);

      return ref;
    },
    waitForRemovals: removals.waitFor,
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
      operations: locks.operations,
      workers: [removals.worker, createRenewals(parts), signIns.worker, locks.worker],
      projections: [
        kit.projection(stored.projection),
        kit.projection(SITES_PROJECTION),
        kit.projection(PENDING_SIGN_INS_PROJECTION),
        kit.projection(LOCKS_PROJECTION),
      ],
    }),

    // It runs what a feature does when you signed in, inside the write that saves the token.
    access: 'feature-code',
    check: (uses) =>
      readRepeatedType(uses) ?? (options.browsers === undefined ? readBrowserSignIn(uses) : null),
    finishSignIn: signIns.finish,
    scrubText: scrub.scrubText,
    scrubPayload: makePayloadScrubber(options.alsoKnown),
    scrubBytes: scrub.scrubBytes,
    scanText: makeTextScanner(scrub),
    canHoldSecret,
    readLock: locks.readLock,
    readLockNeeds: locks.readLockNeeds,
    runWithTapKey: locks.runWithTapKey,
    handlePasskeyAdded: locks.handlePasskeyAdded,
    handlePasskeyEnd: locks.handlePasskeyEnd,
    readPasskeyNeeds: locks.readPasskeyNeeds,
    unsealing: {
      fetch: (secret, url, init, out) => getRunning().door.fetch(unseal(secret), url, init, out),
      connect: (secret, url, request, out) =>
        getRunning().door.connect(unseal(secret), url, request, out),
      fillPage: async (request, fillPage) => {
        const attempt = checkAttempt(request.attempt);

        const fields = request.fields.map((field) => ({
          control: field.control,
          held: unseal(field.secret),
        }));

        const report = await getRunning().door.fillPage(
          {
            attempt,
            tab: request.tab,
            values: request.values ?? [],
            fields,
            expect: request.expect ?? [],
            submit: request.submit,
          },
          fillPage,
        );

        return report;
      },
      pageChecks: {
        findRequestRefusal: (request) => getRunning().door.pageChecks.findRequestRefusal(request),
        findTabRefusal: (tab) => getRunning().door.pageChecks.findTabRefusal(tab),
      },
    },
    start: (uses, context) => {
      const door = createSecretDoor({ clock: context.clock, scrub, openLocked: locks.openLocked });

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

        if (use.hooks !== undefined) {
          hooks.set(prefix, use.hooks);
        }

        return use.attach(buildHandle(prefix, use.options));
      });

      // After every holder is known, so a secret with no sites of its own takes its holder's.
      const known = readKnown();

      return {
        works: ['secrets.renew', 'secrets.revoke', 'secrets.sign-in'],
        ready: known,
        stop: () => {
          for (const release of releases) {
            release();
          }

          holders.clear();
          hooks.clear();
          locks.clear();

          state.running = null;

          return Promise.resolve([]);
        },
      };
    },
  };
}
