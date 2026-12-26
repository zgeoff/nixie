import { NeedsUserError } from '@heynixie/kernel';
import type { ActionID, ServiceContext } from '@heynixie/kernel';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildReveal } from './build-reveal.ts';
import type { RevealReads, Revealed } from './build-reveal.ts';
import { openSealedValue } from './open-sealed-value.ts';
import type { KeyHolder, SecretsKit, SecretsTx, Stored } from './types.ts';

export interface SealedReadsPlan {
  readonly kit: SecretsKit;
  readonly stored: Pick<Stored, 'listSealed' | 'readValue'>;

  // null in a distribution where no secret can be sealed
  readonly keyHolder: KeyHolder | null;
  readonly getContext: () => ServiceContext;

  // Whether the secret's use says that you may see its value.
  readonly isRevealable: (ref: string) => boolean;

  // Why the secret's use shows no value of it now, or null.
  readonly readRefusal: RevealReads['readRefusal'];
}

interface OpenedByKey {
  readonly keyID: string;
  readonly values: ReadonlyMap<string, string>;
}

// Opens sealed values for one action, each with the key that the key holder gives it.
export function createSealedReads(plan: SealedReadsPlan) {
  const holder = plan.keyHolder;

  const closed =
    holder === null
      ? 'That secret is sealed, and nothing in this nixie opens it.'
      : `That secret is sealed. ${holder.howToOpen}`;

  // The values of these sealed secrets, or null when the action has no key for them now.
  const readOpened = plan.kit.readPort(
    async (tx, actionID: ActionID, refs: readonly string[]): Promise<OpenedByKey | null> => {
      const wanted = await plan.stored.listSealed(tx, { refs });

      const [keyID, ...others] = new Set(wanted.map((secret) => secret.keyID));

      if (keyID === undefined || wanted.length !== new Set(refs).size) {
        throw new SecretRefusedError('that secret is not sealed any more, so try again');
      }

      if (others.length > 0) {
        throw new SecretRefusedError(
          'an action opens secrets under one key, and these are sealed under two',
        );
      }

      if (holder === null) {
        throw new SecretRefusedError(closed);
      }

      const key = await holder.readKey(tx.wired, { actionID, keyID, refs, reader: 'attempt' });

      if (key === null) {
        return null;
      }

      const values = new Map<string, string>();

      for (const secret of wanted) {
        const value = secret.sealed === null ? null : openSealedValue(key, secret.sealed);

        if (value === null) {
          throw new SecretRefusedError('nixie can’t read what is sealed there', { why: 'missing' });
        }

        values.set(secret.ref, value);
      }

      key.fill(0);

      return { keyID, values };
    },
  );

  const readRevealed = async (
    tx: SecretsTx,
    ref: string,
    actionID: ActionID,
  ): Promise<Revealed> => {
    if (!plan.isRevealable(ref)) {
      return { kind: 'not-found' };
    }

    const read = await plan.stored.readValue(tx, ref);

    if (read.kind === 'present') {
      return { kind: 'opened', value: read.value };
    }

    // Nobody sees the private half of a key pair.
    if (read.kind === 'missing' || read.kind === 'key-pair') {
      return { kind: 'not-found' };
    }

    const [secret] = await plan.stored.listSealed(tx, { refs: [ref] });

    if (holder === null || secret === undefined || secret.sealed === null) {
      return { kind: 'locked' };
    }

    const key = await holder.readKey(tx.wired, {
      actionID,
      keyID: secret.keyID,
      refs: [ref],
      reader: 'apply',
    });

    const value = key === null ? null : openSealedValue(key, secret.sealed);

    key?.fill(0);

    return value === null ? { kind: 'locked' } : { kind: 'opened', value };
  };

  return {
    operations: {
      'secrets.reveal': buildReveal(plan.kit, closed, {
        readRefusal: plan.readRefusal,
        readRevealed,
      }),
    },

    // Opens sealed secrets once for a send's attempt. Asks you when the action has no key for them.
    openSealed: async (
      actionID: ActionID,
      refs: readonly string[],
      signal: AbortSignal,
    ): Promise<ReadonlyMap<string, string>> => {
      const opened = await plan.getContext().read((tx) => readOpened(tx.wired, actionID, refs));

      // Whoever asked may have stopped during the read, and then the key stays for the next attempt.
      signal.throwIfAborted();

      // Another opening of the same action may have used the key up during the read.
      if (opened === null || holder?.takeKey(actionID, opened.keyID) !== true) {
        throw new NeedsUserError(`This needs a secret that is sealed. ${holder?.howToOpen ?? ''}`, {
          changed: 'nothing',
        });
      }

      return opened.values;
    },
  };
}
