import type { ContractInputs, ContractOutputs } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { toSettledResult } from '@zgeoff/std';
import { useEffect, useRef, useState } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import type { NixieClient } from '../types.ts';
import { describePasskeyRefusal } from './describe-passkey-refusal.ts';
import type { PasskeyOptions, PasskeyResponse } from './types.ts';

type AllowedBy = ContractInputs['session']['beginPasskey']['by'];

type Refused = Extract<ContractOutputs['session']['beginPasskey'], { kind: 'refused' }>;

interface Begun {
  readonly endsOthers: boolean;
  readonly options: PasskeyOptions;
  readonly lapsesAtMs: number;
}

// starting: asks whether the code that signed this browser in can add a passkey. needs-replace: only a
// passkey that ends every other one can be added here. blocked: none can be added here at all.
export type AddStep = 'starting' | 'needs-code' | 'needs-replace' | 'ready' | 'blocked';

// What you typed on the page. The code counts only when nixie asked for one, and endsOthers is
// whether you want every other passkey removed.
interface Typed {
  readonly code: string;
  readonly label: string;
  readonly endsOthers: boolean;
}

export interface AddPasskey {
  readonly step: AddStep;
  readonly isPending: boolean;

  // whether nixie stores the passkey now, which leaving no longer stops
  readonly isStoring: boolean;

  // whether nixie may hold other passkeys that you could have it remove
  readonly mayHaveOthers: boolean;

  // what went wrong or what to do next, or null
  readonly message: string | null;

  // Goes on from where it stands. Each press opens the browser's sheet as soon as it can.
  readonly run: (typed: Typed) => Promise<void>;
}

const PRESS_AGAIN = 'Press again to open the passkey sheet.';

// Adds one passkey, over as many presses as the browser and nixie need.
export function useAddPasskey(
  nixie: NixieClient,

  // told once nixie stores the passkey, with false when you have locks that it doesn't open yet
  onAdded: (opensLocks: boolean) => void,
): AddPasskey {
  const [step, setStep] = useState<AddStep>('starting');
  const [isPending, setPending] = useState(false);
  const [isStoring, setStoring] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [mayHaveOthers, setMayHaveOthers] = useState(false);
  const begun = useRef<Begun | null>(null);

  // whether you left, so an answer that comes late changes nothing
  const hasLeft = useRef(false);
  const allowedBy = useRef<AllowedBy>({ kind: 'sign-in-code' });

  // whether nixie takes a passkey here only when it ends every other one
  const mustEndOthers = useRef(false);

  // the passkey that the browser made, until nixie says whether it holds it
  const made = useRef<{ clientActionID: string; response: PasskeyResponse } | null>(null);

  const showRefusal = (refused: Refused): void => {
    setMessage(describePasskeyRefusal(refused.why));

    if (refused.why === 'other-address' || refused.why === 'too-many') {
      mustEndOthers.current = true;

      setStep('needs-replace');
    } else if (refused.why === 'bad-address') {
      setStep('blocked');
    } else if (refused.why === 'bad-code' || refused.why === 'code-used') {
      setMayHaveOthers(true);
      setStep('needs-code');
    } else {
      setStep('ready');
    }
  };

  const begin = async (endsOthers: boolean): Promise<Begun | null> => {
    const answer = await nixie.client.session.beginPasskey({ by: allowedBy.current, endsOthers });

    if (answer.kind === 'refused') {
      begun.current = null;

      showRefusal(answer);

      return null;
    }

    begun.current = {
      endsOthers,
      options: answer.options,
      lapsesAtMs: nixie.now() + answer.options.timeout,
    };

    setStep('ready');

    return begun.current;
  };

  useEffect(() => {
    let isCurrent = true;

    hasLeft.current = false;

    const start = async (): Promise<void> => {
      try {
        const answer = await nixie.client.session.beginPasskey({
          by: { kind: 'sign-in-code' },
          endsOthers: false,
        });

        if (!isCurrent) {
          return;
        }

        if (answer.kind === 'begun') {
          begun.current = {
            endsOthers: false,
            options: answer.options,
            lapsesAtMs: nixie.now() + answer.options.timeout,
          };

          setMayHaveOthers(answer.options.excludeCredentials.length > 0);
          setStep('ready');
        } else if (answer.why === 'bad-code' || answer.why === 'code-used') {
          // you typed no code yet, so nothing went wrong
          setMayHaveOthers(true);
          setStep('needs-code');
        } else {
          showRefusal(answer);
        }
      } catch (error) {
        if (isCurrent) {
          setMessage(describeCallError(error));

          const next = isForbidden(error) ? 'blocked' : 'ready';

          setStep(next);
        }
      }
    };

    void start();

    return () => {
      isCurrent = false;
      hasLeft.current = true;
    };
  }, [nixie]);

  const finish = async (label: string): Promise<void> => {
    if (made.current === null) {
      return;
    }

    setStoring(true);

    const answer = await nixie.client.session.finishPasskey({
      ...made.current,
      label: label === '' ? null : label,
    });

    made.current = null;
    begun.current = null;

    if (answer.kind === 'added') {
      // a code from the host never opens the lock, so the passkey has no copy of its key
      const lock = await toSettledResult(nixie.client.session.readLock({}));

      onAdded(lock.status === 'rejected' || lock.value === null);
    } else {
      showRefusal(answer);
    }
  };

  const goOn = async (typed: Typed): Promise<void> => {
    // an answer about the passkey was lost, so ask again under the same ID
    if (made.current !== null) {
      await finish(typed.label);

      return;
    }

    if (step === 'needs-code') {
      allowedBy.current = { kind: 'host-code', code: typed.code };
    }

    const kept = begun.current;
    const endsOthers = typed.endsOthers || mustEndOthers.current;

    // what the browser wanted a press for stays as it was, so the sheet opens at once
    const isKept = kept !== null && kept.endsOthers === endsOthers && nixie.now() < kept.lapsesAtMs;
    const current = isKept ? kept : await begin(endsOthers);

    if (current === null || hasLeft.current) {
      return;
    }

    const prompted = await nixie.passkeys.prompts.makePasskey(current.options);

    if (hasLeft.current) {
      return;
    }

    if (prompted.kind === 'answered') {
      made.current = { clientActionID: crypto.randomUUID(), response: prompted.response };

      await finish(typed.label);
    } else if (prompted.kind === 'needs-press') {
      setMessage(PRESS_AGAIN);
    } else {
      const sentence =
        prompted.kind === 'cancelled'
          ? 'No passkey was added.'
          : 'This browser could not make a passkey here, so nothing was added.';

      setMessage(sentence);
    }
  };

  return {
    step,
    isPending,
    isStoring,
    mayHaveOthers,
    message,
    run: async (typed) => {
      setPending(true);
      setMessage(null);

      try {
        await goOn(typed);
      } catch (error) {
        setMessage(describeCallError(error));
      } finally {
        setStoring(false);
        setPending(false);
      }
    },
  };
}

// A screen that was signed in for less than you takes no passkey.
function isForbidden(error: unknown): boolean {
  return error instanceof ORPCError && error.code === 'FORBIDDEN';
}
