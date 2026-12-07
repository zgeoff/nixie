import { ORPCError } from '@orpc/client';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import type { LockCopyFailure } from '../lock/lock-copy-error';
import { LockCopyError } from '../lock/lock-copy-error';
import { askLockedPasskey } from '../passkey/ask-locked-passkey';
import { useNixieClient } from '../utils/use-nixie-client';

export type LockedHoldResult =
  | { readonly status: 'resumed' }
  | { readonly status: 'refused' }

  // the passkey prompt was cancelled or its check failed, so nothing changed
  | { readonly status: 'passkey_failed' }

  // the tapped passkey cannot open the vault's lock private key, so no answer was sent
  | ({ readonly status: 'lock_copy' } & LockCopyFailure);

export interface LockedHoldAnswerer {
  readonly send: () => void;
  readonly isPending: boolean;
}

export interface LockedHoldAnswerOptions {
  readonly actionID: string;
  readonly onResult: (result: LockedHoldResult) => void;
}

// Gives the fresh tap that an approved action waits for. What the tap opened lives in the one
// request and is not kept after it returns.
export function useLockedHoldAnswer(options: LockedHoldAnswerOptions): LockedHoldAnswerer {
  const client = useNixieClient().client;
  const clientActionID = useRef<string | null>(null);

  const mutation = useMutation({
    mutationFn: async (): Promise<LockedHoldResult> => {
      clientActionID.current ??= crypto.randomUUID();

      try {
        const tap = await askLockedPasskey(client, {
          kind: 'locked_answer',
          op: 'resume',
          actionID: options.actionID,
        });

        await client.approvals.answerLockedHold({
          actionID: options.actionID,
          clientActionID: clientActionID.current,
          passkey: tap.passkey,
          ...(tap.prf === undefined ? {} : { prf: tap.prf }),
          ...(tap.entryKey === undefined ? {} : { entryKey: tap.entryKey }),
        });

        return { status: 'resumed' };
      } catch (error) {
        return toRefusal(error);
      }
    },
    onSuccess: options.onResult,
  });

  return {
    send: () => {
      mutation.mutate();
    },
    isPending: mutation.isPending,
  };
}

const failureCodes = new Set([
  'NO_PASSKEY',
  'PASSKEY_FAILED',
  'PASSKEY_REQUIRED',
  'NO_PRF',
  'PRF_MISMATCH',
  'NO_COPY',
  'KEY_MISMATCH',
]);

function toRefusal(error: unknown): LockedHoldResult {
  if (error instanceof LockCopyError) {
    return { status: 'lock_copy', reason: error.reason, credentialID: error.credentialID };
  }

  // the browser rejects with a DOMException when the person cancels the passkey prompt
  if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
    return { status: 'passkey_failed' };
  }

  if (error instanceof ORPCError) {
    const code: unknown = error.code;

    return typeof code === 'string' && failureCodes.has(code)
      ? { status: 'passkey_failed' }
      : { status: 'refused' };
  }

  throw error;
}
