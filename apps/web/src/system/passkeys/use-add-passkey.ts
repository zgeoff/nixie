import type { ContractInputs, ContractOutputs } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { useEffect, useRef, useState } from 'react';
import { describeRequestError } from '../errors/describe-request-error.ts';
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

// starting: asks whether the code you typed before, or the one that signed this browser in, can add a
// passkey. blocked: none can be added here at all.
type AddStep = 'starting' | 'needs-code' | 'ready' | 'blocked';

// What you typed on the page. The code counts only when nixie asked for one.
interface Typed {
  readonly code: string;
  readonly label: string;
}

export interface AddPasskey {
  readonly step: AddStep;
  readonly isPending: boolean;

  // whether nixie stores the passkey now, which leaving no longer stops
  readonly isStoring: boolean;

  // whether you pressed at least once
  readonly hasPressed: boolean;

  // whether nixie may hold other passkeys that you could have it remove
  readonly mayHaveOthers: boolean;

  // Whether adding one ends every other passkey. The page shows it, and nothing else decides it.
  readonly endsOthers: boolean;

  // Whether you can't change that now: nixie takes a passkey here in no other way, or the one under
  // way was begun with it.
  readonly isChoiceFixed: boolean;
  readonly updateEndsOthers: (endsOthers: boolean) => void;

  // what went wrong or what to do next, or null
  readonly message: string | null;

  // Goes on from where it stands. Each press opens the browser's sheet as soon as it can.
  readonly run: (typed: Typed) => Promise<void>;
}

const PRESS_AGAIN = 'Press again to open the passkey sheet.';

const SIGN_IN_CODE_SPENT =
  'The code that signed this browser in was used already or lapsed, so nothing was added.';

// Adds one passkey, over as many presses as the browser and nixie need.
export function useAddPasskey(
  nixie: NixieClient,

  // the code that you typed before, or null for the one that signed this browser in
  typedCode: string | null,

  // whether a passkey you have may still allow the new one, so nixie is asked about no code yet
  isCodeOptional: boolean,

  // told once nixie stores the passkey, and waited for
  onAdded: (passkeyID: string) => Promise<void>,
): AddPasskey {
  const firstStep = isCodeOptional ? 'needs-code' : 'starting';
  const [step, setStep] = useState<AddStep>(firstStep);
  const [isPending, setPending] = useState(false);
  const [isStoring, setStoring] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [hasPressed, setPressed] = useState(false);
  const [mayHaveOthers, setMayHaveOthers] = useState(false);
  const [endsOthers, setEndsOthers] = useState(false);

  // whether nixie takes a passkey here only when it ends every other one
  const [mustEndOthers, setMustEndOthers] = useState(false);

  // whether the browser made a passkey that nixie hasn't answered for
  const [isMade, setMade] = useState(false);
  const begun = useRef<Begun | null>(null);

  // whether you left, so an answer that comes late changes nothing
  const hasLeft = useRef(false);

  const firstAllowedBy: AllowedBy =
    typedCode === null ? { kind: 'sign-in-code' } : { kind: 'host-code', code: typedCode };

  const allowedBy = useRef(firstAllowedBy);

  // the passkey that the browser made, until nixie says whether it holds it
  const made = useRef<{ clientActionID: string; response: PasskeyResponse } | null>(null);

  // Shows why nixie refused. signInSentence stands in when it refused the code of the sign-in, which you
  // never typed.
  const showRefusal = (refused: Refused, signInSentence: string | null): void => {
    const isCodeRefused = refused.why === 'bad-code' || refused.why === 'code-used';

    const sentence =
      isCodeRefused && allowedBy.current.kind === 'sign-in-code'
        ? signInSentence
        : describePasskeyRefusal(refused.why);

    setMessage(sentence);

    if (refused.why === 'other-address' || refused.why === 'too-many') {
      setMayHaveOthers(true);
      setMustEndOthers(true);
      setEndsOthers(true);
      setStep('ready');
    } else if (refused.why === 'bad-address') {
      setStep('blocked');
    } else if (isCodeRefused) {
      setMayHaveOthers(true);
      setStep('needs-code');
    } else {
      setStep('ready');
    }
  };

  const begin = async (): Promise<Begun | null> => {
    const answer = await nixie.client.session.beginPasskey({ by: allowedBy.current, endsOthers });

    if (answer.kind === 'refused') {
      begun.current = null;

      // the browser made nothing yet, so the page asks for a code and nothing went wrong
      showRefusal(answer, null);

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

    const leave = (): void => {
      isCurrent = false;
      hasLeft.current = true;
    };

    if (isCodeOptional) {
      return leave;
    }

    const start = async (): Promise<void> => {
      try {
        const answer = await nixie.client.session.beginPasskey({
          by: allowedBy.current,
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
        } else {
          showRefusal(answer, null);
        }
      } catch (error) {
        if (isCurrent) {
          setMessage(describeRequestError(error));

          const next = isForbidden(error) ? 'blocked' : 'ready';

          setStep(next);
        }
      }
    };

    setStep('starting');
    void start();

    return leave;
  }, [nixie, isCodeOptional]);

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

    setMade(false);

    if (answer.kind === 'added') {
      await onAdded(answer.passkeyID);
    } else {
      showRefusal(answer, SIGN_IN_CODE_SPENT);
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

    // what the browser wanted a press for stays as it was, so the sheet opens at once
    const isKept = kept !== null && kept.endsOthers === endsOthers && nixie.now() < kept.lapsesAtMs;
    const current = isKept ? kept : await begin();

    if (current === null || hasLeft.current) {
      return;
    }

    const prompted = await nixie.passkeys.prompts.makePasskey(current.options);

    if (hasLeft.current) {
      return;
    }

    if (prompted.kind === 'answered') {
      made.current = { clientActionID: crypto.randomUUID(), response: prompted.response };

      setMade(true);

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
    hasPressed,
    mayHaveOthers,
    endsOthers,
    isChoiceFixed: isPending || isMade || mustEndOthers,
    updateEndsOthers: setEndsOthers,
    message,
    run: async (typed) => {
      setPressed(true);
      setPending(true);
      setMessage(null);

      try {
        await goOn(typed);
      } catch (error) {
        setMessage(describeRequestError(error));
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
