import { checkAttempt, defineFeature } from '@heynixie/kernel';
import type { ReadTx, SealedSecret } from '@heynixie/kernel';
import { parseSites } from '../binding/parse-sites.ts';
import { createSealedReads } from '../key-holder/create-sealed-reads.ts';
import { makeTextScanner } from '../scan/make-text-scanner.ts';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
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
import type { ValueShape } from '../types.ts';
import { createSecretDoor } from '../use/create-secret-door.ts';
import type { ClientRead, HeldUse, SecretUse } from '../use/types.ts';
import { SECRETS_SERVICE, attachUse, readAttachable } from './attach-use.ts';
import type { AttachedHandle, KeptSecret, SecretOptions } from './attach-use.ts';
import { canHoldSecret } from './can-hold-secret.ts';
import { createPuts } from './create-puts.ts';
import { createRemovals } from './create-removals.ts';
import { createRenewals } from './create-renewals.ts';
import { createTroubleNotes } from './create-trouble-notes.ts';
import { createValueWrites } from './create-value-writes.ts';
import { findSealRefusal } from './find-seal-refusal.ts';
import { findValueShape } from './find-value-shape.ts';
import { isWithinKept } from './is-within-kept.ts';
import { listClientOrigins } from './list-client-origins.ts';
import { makePayloadScrubber } from './make-payload-scrubber.ts';
import { mergeOwnSites } from './merge-own-sites.ts';
import { readAllOwnSites, readOwnSites, writeOwnSites } from './own-sites.ts';
import type { OwnSites, SitesRead } from './own-sites.ts';
import { parseOwnRef } from './parse-own-ref.ts';
import { pickApprovedSites } from './pick-approved-sites.ts';
import { pickSites } from './pick-sites.ts';
import { prepareUpload } from './prepare-upload.ts';
import { readBrowserSignIn } from './read-browser-sign-in.ts';
import { readRepeatedType } from './read-repeated-type.ts';
import { readSealableRefusal } from './read-sealable-refusal.ts';
import { readSignInAction } from './read-sign-in-action.ts';
import type { Running } from './service-parts.ts';
import { SIGN_INS_MIGRATION } from './sign-ins-migration.ts';
import { SITES_MIGRATION, SITES_PROJECTION } from './sites-projection.ts';
import type { ServiceTables } from './sites-projection.ts';
import { toHolderPrefix } from './to-holder-prefix.ts';
import { toSecretUse } from './to-secret-use.ts';
import type { SealedFor } from './to-secret-use.ts';
import { TRANSFERS_MIGRATION, TRANSFERS_PROJECTION } from './transfers-projection.ts';
import type { SecretsOptions, SecretsService } from './types.ts';
import { writeSignInAction } from './write-sign-in-action.ts';

// The secrets service: it keeps every feature's secrets and hands out sealed secrets for them. Each
// feature reaches only its own, because the service names the holder in each ref and makes each
// sealed secret.
export function createSecrets(options: SecretsOptions): SecretsService {
  const scrub = createSecretScrub(options.alsoKnown);
  const stored = secretsFor<ServiceTables>()({ owner: SECRETS_SERVICE, type: 'secret', scrub });

  const sealed = new WeakMap<SealedSecret, HeldUse>();

  // The holder of each ref that moved from the one its start names.
  const transfers = new Map<string, string>();

  const holderOf = (ref: string) => transfers.get(ref) ?? toHolderPrefix(ref);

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
      secret: { shortIDPrefix: 'sec', forget: 'plain' },
      'sign-in': { shortIDPrefix: 'sgi', forget: 'plain' },
    },
    migrations: [
      ...stored.migrations,
      SITES_MIGRATION,
      SIGN_INS_MIGRATION,
      PENDING_SIGN_INS_MIGRATION,
      TRANSFERS_MIGRATION,
      {
        name: 'drop-removal-time',
        up: (db) => db.schema.alterTable('secrets_removals').dropColumn('at_ms').execute(),
      },
    ],
  });

  const readTransfers = kit.readPort((tx) =>
    tx.db.selectFrom('secrets_transfers').selectAll().execute(),
  );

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

  const findShapeOf = (ref: string, own: SitesRead | undefined): ValueShape | undefined =>
    findValueShape(own, holders.get(holderOf(ref)));

  // Adds the kept value as a start would, once a put's sites are written. New sites may give the
  // value parts, which are scrubbed each on its own too.
  const readKeptIntoScrub = kit.readPort(async (tx, ref: SecretRef) => {
    const own = await readOwnSites(tx, ref);

    await stored.readIntoScrub(tx, (each) => findShapeOf(each, own), ref);
  });

  const keyHolder = options.keyHolder ?? null;

  const sealedReads = createSealedReads({
    kit,
    stored,
    keyHolder,
    getContext: () => getRunning().context,
    isRevealable: (ref) => holders.get(holderOf(ref))?.isRevealable === true,
    readRefusal: (tx, ref) =>
      holders.get(holderOf(ref))?.readRevealRefusal?.(tx.wired, ref) ?? Promise.resolve(null),
  });

  const values = createValueWrites({
    kit,
    stored,
    scrub,
    getRunning,
    findSealRefusal: (ref, own) => findSealRefusal(own, holders.get(holderOf(ref))),
    findShape: findShapeOf,
    readKeptIntoScrub,
  });

  const readVersion = kit.readPort((tx, ref: SecretRef) => stored.readKeptVersion(tx, ref));

  const writeSites = kit.port(async (tx, ref: SecretRef, given: OwnSites) => {
    const kept = await readOwnSites(tx, ref);

    const next = mergeOwnSites(kept, given);

    await writeOwnSites(tx, ref, next, kept);

    // What is on its way was allowed by the sites and the sign-in before.
    tx.afterCommit(() => {
      const door = getRunning().door;

      if (given.signIn === undefined) {
        const holder = holders.get(holderOf(ref));

        door.cutRequests(ref, pickSites({ kind: 'own', ...next }, holder));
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

    const sites = pickSites(own, holders.get(holderOf(ref)));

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
      if (holders.get(holderOf(target.ref)) !== target.options) {
        throw new SecretRefusedError('This key has changed holders.');
      }

      let own = await readSites(tx.wired, target.ref);

      if (target.scope !== undefined) {
        const scoped = target.options.scoped;

        if (scoped === undefined || own.kind === 'lost') {
          throw new SecretRefusedError('This key is no longer available.');
        }

        const binding = target.scope.binding;
        const grantID = target.scope.grantID;

        const approved = await scoped.readGrant(tx.wired, target.ref, grantID, binding);

        const installed = Object.hasOwn(scoped.bindings, binding)
          ? scoped.bindings[binding]
          : undefined;

        const sites = pickApprovedSites(approved, installed);

        own = { kind: 'own', sites };
      }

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

  const puts = createPuts({
    values,
    writeSites,
    readSites,
    readKeptIntoScrub,
    findSignInAction,
    noteSignInAction,
  });

  const buildHandle = (prefix: string, own: SecretOptions): AttachedHandle => {
    const parseOwn = (ref: string): SecretRef =>
      parseOwnRef({ prefix, options: own, holderOf }, ref);

    return {
      begin: (tx, asked) => signIns.begin(prefix, tx, asked),
      put: (tx, asked, key) => puts.put({ prefix, options: own, holderOf }, tx, asked, key),
      sealUnder: (tx, refs, key) =>
        values.seal(
          tx.wired,
          [...new Set(refs)].map((ref) => parseOwn(ref)),
          key,
        ),
      unseal: (tx, key) => values.open(tx.wired, prefix, key),
      listSealed: (tx) => values.listSealed(tx.wired, prefix),
      readDoesOpen: (tx, key) => values.readDoesOpen(tx.wired, prefix, key),
      remove: (tx, ref, given) => {
        if (holderOf(ref) !== prefix) {
          return Promise.resolve(false);
        }

        const secretRef = parseSecretRef(ref);

        return given?.old === 'dropped'
          ? values.drop(tx.wired, secretRef, own)
          : values.remove(tx.wired, secretRef);
      },
      list: async (tx) => {
        const all = await listAll(tx.wired);

        const kept = all.heads.filter(
          (head) => holderOf(head.ref) === prefix && !all.withdrawn.includes(head.ref),
        );

        return {
          kept: kept.map((head): KeptSecret => {
            const sites = head.isKeyPair ? null : pickSites(all.sites.get(head.ref), own);

            return {
              ref: head.ref,
              label: head.label,
              sites,
              isEnded: head.isEnded,
              isTooShortToScrub: head.isTooShortToScrub,
              fingerprint: head.fingerprint,
              keyID: head.keyID,
            };
          }),
          removed: [
            ...all.removing.map((ref) => ({ ref, outcome: 'pending' as const })),
            ...all.removed,
          ].filter((entry) => holderOf(entry.ref) === prefix),
        };
      },
      sign: async (ref, bytes) => {
        const signer = parseOwn(ref);

        const signature = await getRunning().context.read((tx) =>
          values.readSignature(tx.wired, signer, bytes),
        );

        return signature;
      },
      cutGrant: (ref, grantID) => {
        getRunning().door.cutGrant(parseOwn(ref), grantID);
      },
      prepareUpload: (ref, binding, grantID) =>
        prepareUpload(parts, seal, {
          ref: parseOwn(ref),
          options: own,
          scope: { binding, grantID },
        }),
      sealFor: (ref, binding, grantID) => {
        const target = { ref: parseOwn(ref), options: own, scope: { binding, grantID } };

        return seal({ ref: target.ref, grantID, readUse: () => readUse(target) });
      },
      seal: (ref, part, expiryPart) => {
        if (own.scoped !== undefined) {
          throw new SecretRefusedError('Choose an approved use for this key.');
        }

        const target = { ref: parseOwn(ref), options: own };

        return seal({ ref: target.ref, part, expiryPart, readUse: () => readUse(target) });
      },
    };
  };

  const parts = { kit, stored, holderOf, holders, getRunning, readUse };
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

      return ref !== undefined && holderOf(ref).startsWith(feature) ? ref : null;
    },
    readClient,
    readGrants,
    checkReplace: async (tx, holder, ref, next) => {
      const kept = holderOf(ref) === holder ? await readSites(tx.wired, parseSecretRef(ref)) : null;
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
        await values.write(wired, ref, token.value, { old: token.old });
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
      operations: sealedReads.operations,
      workers: [removals.worker, createRenewals(parts), signIns.worker],
      projections: [
        kit.projection(stored.projection),
        kit.projection(SITES_PROJECTION),
        kit.projection(TRANSFERS_PROJECTION),
        kit.projection(PENDING_SIGN_INS_PROJECTION),
      ],
    }),

    // It runs what a feature does when you signed in, inside the write that saves the token.
    access: 'feature-code',
    check: (uses) =>
      readRepeatedType(uses) ??
      readSealableRefusal(uses, keyHolder?.feature ?? null) ??
      (options.browsers === undefined ? readBrowserSignIn(uses) : null),
    finishSignIn: signIns.finish,
    scrubText: scrub.scrubText,
    scrubPayload: makePayloadScrubber(options.alsoKnown),
    scrubBytes: scrub.scrubBytes,
    scanText: makeTextScanner(scrub),
    canHoldSecret,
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
            ...(request.submitOrigin === undefined ? {} : { submitOrigin: request.submitOrigin }),
            ...(request.cardFields === undefined ? {} : { cardFields: request.cardFields }),
          },
          fillPage,
        );

        return report;
      },
      pageChecks: {
        findRequestRefusal: (request) => getRunning().door.pageChecks.findRequestRefusal(request),
        findTabRefusal: (tab) => getRunning().door.pageChecks.findTabRefusal(tab),
        findPictureRefusal: (tab) => getRunning().door.pageChecks.findPictureRefusal(tab),
      },
    },
    start: (uses, context) => {
      const door = createSecretDoor({
        clock: context.clock,
        scrub,
        openSealed: sealedReads.openSealed,
      });

      const readKnown = async () => {
        await context.read(async (tx) => {
          for (const move of await readTransfers(tx.wired)) {
            transfers.set(move.ref, move.holder);
          }

          const sites = await readEveryOwnSites(tx.wired);

          await stored.readIntoScrub(tx, (ref) => findShapeOf(ref, sites.get(ref)));

          await readSignIns(tx.wired);
        });

        scrub.prepare();
      };

      state.running = { door, context };

      const releases = uses.map((installed) => {
        const use = readAttachable(installed)[attachUse];
        const prefix = `${installed.feature}/${use.options.type}/`;
        const declared = parseReleaseSites(use.options);

        holders.set(prefix, declared);

        if (use.hooks !== undefined) {
          hooks.set(prefix, use.hooks);
        }

        return use.attach(buildHandle(prefix, declared));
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

          transfers.clear();
          holders.clear();
          hooks.clear();
          keyHolder?.dropKeys();
          state.running = null;

          return Promise.resolve([]);
        },
      };
    },
  };
}

// Throws at the start for a release's sites that a put would refuse, before any request goes by them.
function parseReleaseSites(given: SecretOptions): SecretOptions {
  if (given.scoped !== undefined) {
    for (const sites of Object.values(given.scoped.bindings)) {
      parseSites(sites);
    }
  }

  const releaseSites = given.releaseSites?.map((sites) => parseSites(sites));

  return releaseSites === undefined ? given : { ...given, releaseSites };
}
