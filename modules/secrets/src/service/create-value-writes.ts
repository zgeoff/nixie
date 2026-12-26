import type { WiredRead, WriteTx } from '@heynixie/kernel';
import { openSealedValue } from '../key-holder/open-sealed-value.ts';
import { sealValue } from '../key-holder/seal-value.ts';
import type { SecretsKit, Stored, ValueKey } from '../key-holder/types.ts';
import { createKeyPair } from '../made/create-key-pair.ts';
import { signBytes } from '../made/sign-bytes.ts';
import { collectHiddenTexts } from '../parts/collect-hidden-texts.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { SecretRef } from '../stored/types.ts';
import type { SecretScrub, ValueShape } from '../types.ts';
import type { SecretOptions } from './attach-use.ts';
import { readAllOwnSites, readOwnSites, writeSitesDrop } from './own-sites.ts';
import type { SitesRead } from './own-sites.ts';
import type { Running } from './service-parts.ts';
import { SITES_KINDS } from './sites-projection.ts';

export interface ValueWritesPlan {
  readonly kit: SecretsKit;
  readonly stored: Stored;
  readonly scrub: Pick<SecretScrub, 'remove'>;
  readonly getRunning: () => Running;

  // Why a secret with these sites of its own can't be sealed, or null.
  readonly findSealRefusal: (ref: SecretRef, own: SitesRead) => string | null;

  // The noun and the parts of a secret's value now, or undefined for one that no page takes.
  readonly findShape: (ref: string, own: SitesRead | undefined) => ValueShape | undefined;

  // Adds the kept value to the scrub as a start would.
  readonly readKeptIntoScrub: (wired: WiredRead, ref: SecretRef) => Promise<void>;
}

interface NewValue {
  readonly value: string;
  readonly label: string;
  readonly shortID?: string | null | undefined;

  // What seals it from the start, or nothing for a value that nixie can open.
  readonly key?: ValueKey | undefined;
}

interface ValueWriteOptions {
  readonly key?: ValueKey | undefined;
  readonly old: 'dropped' | 'forgotten';
}

interface KeyPairLabel {
  readonly label: string;
  readonly shortID?: string | null | undefined;
}

// Everything that keeps, changes, seals, opens or removes a value, each in its caller's transaction.
export function createValueWrites(plan: ValueWritesPlan) {
  const kit = plan.kit;
  const stored = plan.stored;
  const getRunning = plan.getRunning;

  // Takes each value and its parts off the scrub's list once the write commits, but for a text that
  // nixie still holds elsewhere.
  const unscrub = async (
    tx: WriteTx<ServiceScope>,
    secrets: ReadonlyMap<SecretRef, string>,
  ): Promise<void> => {
    const sites = await readAllOwnSites(tx);

    const listTexts = (held: ReadonlyMap<SecretRef, string>): readonly string[] =>
      [...held].flatMap(([ref, value]) =>
        collectHiddenTexts(value, plan.findShape(ref, sites.get(ref))).map((hidden) => hidden.text),
      );

    const sealed = listTexts(secrets);

    const kept = await stored.readValues(tx);

    const known = new Set([
      ...listTexts(kept),
      ...[...sites.values()].map((own) =>
        own.kind === 'own' ? own.signIn?.clientSecret : undefined,
      ),
    ]);

    tx.afterCommit(() => {
      for (const text of sealed) {
        if (!known.has(text)) {
          plan.scrub.remove(text);
        }
      }
    });
  };

  const sealSecrets = kit.port(async (tx, refs: readonly SecretRef[], key: ValueKey) => {
    if (refs.length === 0) {
      throw new SecretRefusedError('name at least one secret to seal');
    }

    const secrets: { ref: SecretRef; value: string }[] = [];

    for (const ref of refs) {
      const own = await readOwnSites(tx, ref);

      const refusal = plan.findSealRefusal(ref, own);

      if (refusal !== null) {
        throw new SecretRefusedError(refusal);
      }

      const read = await stored.readValue(tx, ref);

      if (read.kind === 'missing') {
        throw new SecretRefusedError('that secret is gone', { why: 'missing' });
      }

      if (read.kind === 'sealed') {
        throw new SecretRefusedError('that secret is sealed already');
      }

      if (read.kind === 'key-pair') {
        throw new SecretRefusedError('a key pair can’t be sealed, because nixie signs with it');
      }

      secrets.push({ ref, value: read.value });
    }

    for (const secret of secrets) {
      const sealed = await stored.seal(
        tx,
        secret.ref,
        key.keyID,
        sealValue(key.key, secret.ref, secret.value),
      );

      if (sealed.kind !== 'applied') {
        throw new SecretRefusedError('that secret is gone', { why: 'missing' });
      }
    }

    await unscrub(tx, new Map(secrets.map((secret) => [secret.ref, secret.value])));

    tx.afterCommit(() => {
      for (const ref of refs) {
        getRunning().door.cut(ref);
      }
    });
  });

  // Opens every secret that the key seals, of this holder alone.
  const openSecrets = kit.port(async (tx, prefix: string, key: ValueKey) => {
    const secrets = await stored.listSealed(tx, { keyID: key.keyID });

    for (const secret of secrets) {
      const value =
        secret.sealed === null || !secret.ref.startsWith(prefix)
          ? null
          : openSealedValue(key.key, secret.sealed);

      if (value === null) {
        throw new SecretRefusedError('that key does not open what is sealed');
      }

      await stored.open(tx, secret.ref, value);
      await plan.readKeptIntoScrub(tx.wired, secret.ref);
    }
  });

  const readDoesOpen = kit.readPort(async (tx, prefix: string, key: ValueKey) => {
    const secrets = await stored.listSealed(tx, { keyID: key.keyID });

    return (
      secrets.length > 0 &&
      secrets.every(
        (secret) =>
          secret.ref.startsWith(prefix) &&
          secret.sealed !== null &&
          openSealedValue(key.key, secret.sealed) !== null,
      )
    );
  });

  const listSealed = kit.readPort(async (tx, prefix: string) => {
    const all = await stored.listKeyIDs(tx);

    return {
      isWhole: await tx.readIsWhole([stored.projection.name]),
      sealed: all.filter((secret) => secret.ref.startsWith(prefix)),
    };
  });

  const readKeyID = kit.readPort((tx, ref: SecretRef) => stored.readKeyID(tx, ref));

  const addKeyPair = kit.port(async (tx, prefix: string, given: KeyPairLabel) => {
    const pair = createKeyPair();

    const ref = await stored.createKeyPair(tx, pair.privateKey, {
      label: given.label,
      shortID: given.shortID,
      prefix,
    });

    return { ref, publicKey: pair.publicKey };
  });

  const readIsKeyPair = kit.readPort(async (tx, ref: SecretRef) => {
    const key = await stored.readSigningKey(tx, ref);

    return key !== null;
  });

  // Reads the key and signs in one transaction, so a removal comes before the signature or after it.
  const readSignature = kit.readPort(async (tx, ref: SecretRef, bytes: Uint8Array) => {
    const key = await stored.readSigningKey(tx, ref);

    if (key === null) {
      throw new SecretRefusedError('there is no key pair to sign with', { why: 'missing' });
    }

    return signBytes(key, bytes);
  });

  const add = kit.port(async (tx, prefix: string, given: NewValue) => {
    const meta = { label: given.label, shortID: given.shortID, prefix };
    const key = given.key;

    if (key === undefined) {
      const head = await stored.create(tx, given.value, meta);

      return head.ref;
    }

    return stored.createSealed(tx, key.keyID, meta, (ref) => sealValue(key.key, ref, given.value));
  });

  const writeValue = kit.port(
    async (tx, ref: SecretRef, value: string | undefined, options: ValueWriteOptions) => {
      const key = options.key;

      const base = await stored.readKeptVersion(tx, ref);

      if (base === null) {
        throw new SecretRefusedError('that secret is gone', { why: 'missing' });
      }

      if (value !== undefined) {
        const keyID = await stored.readKeyID(tx, ref);

        if (keyID !== null && key === undefined) {
          throw new SecretRefusedError(
            'that secret is sealed, so nothing replaces it without its key',
          );
        }

        if (keyID !== (key?.keyID ?? null)) {
          throw new SecretRefusedError('that secret is not under this key');
        }

        await (key === undefined
          ? stored.replace(tx, ref, value, { base, old: options.old })
          : stored.seal(tx, ref, key.keyID, sealValue(key.key, ref, value)));

        // A live token came from the value before.
        tx.afterCommit(() => {
          getRunning().door.cut(ref);
        });
      }
    },
  );

  const writeRemoval = kit.port(async (tx, ref: SecretRef) => {
    const withdrawn = await stored.withdraw(tx, ref);

    if (withdrawn.kind !== 'applied') {
      return false;
    }

    tx.afterCommit(() => {
      getRunning().door.cutRemoved(ref);
    });

    return true;
  });

  // Its last step comes with it, because no provider waits to hear that it ended.
  const writeDrop = kit.port(async (tx, ref: SecretRef, holder: Pick<SecretOptions, 'signIn'>) => {
    const own = await readOwnSites(tx, ref);

    const signIn = (own.kind === 'own' ? own.signIn : undefined) ?? holder.signIn;

    if (signIn !== undefined) {
      throw new SecretRefusedError('a sign-in ends at its provider first, so it is never dropped');
    }

    const isDropped = await stored.drop(tx, ref);

    if (!isDropped) {
      return false;
    }

    await writeSitesDrop(tx, ref);

    await tx.append({
      kind: SITES_KINDS.removed,
      subject: tx.newSubject('secrets.secret'),
      clear: { ref, outcome: own.kind === 'lost' ? 'unknown' : 'not-attempted' },
    });

    tx.afterCommit(() => {
      getRunning().door.cutRemoved(ref);
    });

    return true;
  });

  return {
    readKeyID,
    readDoesOpen,
    listSealed,
    readIsKeyPair,
    readSignature,
    add,
    addKeyPair,
    write: writeValue,
    remove: writeRemoval,
    drop: writeDrop,
    seal: sealSecrets,
    open: openSecrets,
  };
}
