import type { ContractInputs, ContractOutputs } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { z } from 'zod';
import type { LockCopyFailure } from '../lock/lock-copy-error';
import { LockCopyError } from '../lock/lock-copy-error';
import { askLockedPasskey } from '../passkey/ask-locked-passkey';
import { writeWithPasskey } from '../passkey/write-with-passkey';
import { useNixieClient } from '../utils/use-nixie-client';

type ApprovalAnswerInput = Omit<
  ContractInputs['approvals']['answerProposal'],
  'clientActionID' | 'passkey'
>;

type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;

type ApprovalAnswerResult = ContractOutputs['approvals']['answerProposal'];

export type ApprovalOutcome =
  | { readonly status: 'answered'; readonly result: ApprovalAnswerResult }
  | { readonly status: 'conflict' }
  | { readonly status: 'closed' }
  | { readonly status: 'refused'; readonly reason: string }

  // no passkey is registered, so nothing changed
  | { readonly status: 'no_passkey' }

  // the passkey prompt was cancelled or the check failed, so nothing changed
  | { readonly status: 'passkey_failed' }

  // the tapped passkey cannot open the vault's lock private key, so no answer was sent
  | ({ readonly status: 'lock_copy' } & LockCopyFailure);

export interface ApprovalAnswerer {
  readonly send: (input: ApprovalAnswerInput) => void;
  readonly isPending: boolean;

  // true when the answer failed before the host settled it, so a second tap sends it again
  readonly isFailed: boolean;
}

export interface ApprovalAnswerOptions {
  readonly onOutcome: (outcome: ApprovalOutcome) => void;

  // the choices of the row that take a passkey, which the answer asks for before it sends one
  readonly passkeyChoices: readonly ApprovalAnswerInput['choice'][];

  // true when approving the row reads a secret that only a fresh tap opens, so the answer sends what
  // the tap opened too and no window covers it
  readonly isFreshTap?: boolean;
}

// Sends one answer through the checked path. A second send of the same answer reuses its client
// action ID, so a retry after a lost reply settles once. A choice that takes a passkey asks for an
// assertion unless the session's last tap covers it.
export function useApprovalAnswer(options: ApprovalAnswerOptions): ApprovalAnswerer {
  const client = useNixieClient().client;
  const last = useRef<{ readonly signature: string; readonly clientActionID: string } | null>(null);

  const mutation = useMutation({
    mutationFn: async (input: ApprovalAnswerInput): Promise<ApprovalOutcome> => {
      const signature = JSON.stringify(input);

      const clientActionID =
        last.current?.signature === signature ? last.current.clientActionID : crypto.randomUUID();

      last.current = { signature, clientActionID };

      try {
        const answer = (passkey: Assertion | undefined) =>
          client.approvals.answerProposal({
            ...input,
            clientActionID,
            ...(passkey === undefined ? {} : { passkey }),
          });

        if (options.isFreshTap === true && input.choice === 'approve') {
          const tap = await askLockedPasskey(client, {
            kind: 'locked_answer',
            op: 'answer',
            proposalID: input.proposalID,
            actionHash: input.actionHash,
          });

          // what the tap opened lives in this call alone and is not kept after the request returns
          const result = await client.approvals.answerProposal({
            ...input,
            clientActionID,
            passkey: tap.passkey,
            ...(tap.prf === undefined ? {} : { prf: tap.prf }),
            ...(tap.entryKey === undefined ? {} : { entryKey: tap.entryKey }),
          });

          return { status: 'answered', result };
        }

        if (!options.passkeyChoices.includes(input.choice) && input.trust === undefined) {
          return { status: 'answered', result: await answer(undefined) };
        }

        const result = await writeWithPasskey(
          client,
          {
            kind: 'answer',
            proposalID: input.proposalID,
            actionHash: input.actionHash,
            choice: input.choice,
            ...(input.ruleHash === undefined ? {} : { ruleHash: input.ruleHash }),
            ...(input.trust === undefined ? {} : { trust: input.trust }),
            ...(input.placeHash === undefined ? {} : { placeHash: input.placeHash }),
            ...(input.tickedPlaces === undefined ? {} : { tickedPlaces: input.tickedPlaces }),
          },
          answer,
        );

        return { status: 'answered', result };
      } catch (error) {
        const outcome = toRefusal(error);

        if (outcome === null) {
          throw error;
        }

        // the host keeps the refusal under this ID, so the next try needs its own
        if (outcome.status === 'refused' && outcome.reason === 'client_action_id_reused') {
          last.current = null;
        }

        return outcome;
      }
    },
    onSuccess: options.onOutcome,
  });

  return {
    send: (input) => {
      mutation.mutate(input);
    },
    isPending: mutation.isPending,
    isFailed: mutation.isError,
  };
}

const refusalSchema = z.object({ reason: z.string() });

function toRefusal(error: unknown): ApprovalOutcome | null {
  if (error instanceof LockCopyError) {
    return { status: 'lock_copy', reason: error.reason, credentialID: error.credentialID };
  }

  // the browser rejects with a DOMException when the person cancels the passkey prompt
  if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
    return { status: 'passkey_failed' };
  }

  if (!(error instanceof ORPCError)) {
    return null;
  }

  if (
    error.code === 'NO_PRF' ||
    error.code === 'PRF_MISMATCH' ||
    error.code === 'NO_COPY' ||
    error.code === 'KEY_MISMATCH'
  ) {
    return { status: 'passkey_failed' };
  }

  if (error.code === 'NO_PASSKEY') {
    return { status: 'no_passkey' };
  }

  if (error.code === 'PASSKEY_FAILED' || error.code === 'PASSKEY_REQUIRED') {
    return { status: 'passkey_failed' };
  }

  if (error.code === 'CONFLICT') {
    return { status: 'conflict' };
  }

  if (error.code === 'CLOSED') {
    return { status: 'closed' };
  }

  if (error.code === 'CLIENT_ACTION_ID_REUSED') {
    return { status: 'refused', reason: 'client_action_id_reused' };
  }

  if (error.code === 'NOT_ALLOWED') {
    const data = refusalSchema.safeParse(error.data);

    return { status: 'refused', reason: data.success ? data.data.reason : 'not_allowed' };
  }

  return null;
}
