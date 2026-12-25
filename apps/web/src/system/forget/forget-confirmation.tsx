import type { OutputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import { isRecord } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { describePressError } from '../errors/describe-press-error.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import type { ForgetCall, SubjectRef } from '../modules/types.ts';
import { pageStyles } from '../shell/page-styles.ts';
import type { OperationName } from '../types.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from './constants.ts';
import { ForgetLines } from './forget-lines.tsx';
import { useForgetPlan } from './use-forget-plan.ts';

export interface ForgetConfirmationProps {
  readonly subject: SubjectRef;

  // names the group, such as: Forget this message
  readonly label: string;

  // asks, and says what goes, such as: Forget this message for good? nixie erases its text.
  readonly question: string;

  // what stays of the subject itself, ahead of the text elsewhere that may repeat it. A module that
  // gives its own forget says this in its own lines.
  readonly stays?: string | null;

  // the module whose program made the subject. When it can't answer, the files may stay.
  readonly ranBy?: string | null;

  // the private words of the action you forget, when you opened them
  readonly opened?: OutputOf<'kernel.result'> | null;

  // Offers no forget when a module can't answer. The conversation alone sets it, for its messages
  // and its tool calls.
  readonly needsEveryAnswer?: boolean;

  // the read that showed the subject, which keeps the forget off while it may be old
  readonly shownBy: OperationName;
  readonly onClosed: () => void;

  // The second argument is the forget that nixie ran, which may have taken more than the subject.
  readonly onForgotten: (mayLeaveQuotes: boolean, ran: ForgetCall) => void;
}

// Says what a forget takes and leaves, then forgets on a second press. The button waits for the
// answers, so you read them first. A module that can't answer keeps it off only where the page needs
// every answer.
export function ForgetConfirmation(props: ForgetConfirmationProps): ReactNode {
  const plan = useForgetPlan(props.subject, props.opened ?? null).data;
  const call = plan?.call ?? null;
  const press = usePress(call?.operation ?? 'kernel.forget', props.subject.id);
  const isCatchingUp = useCatchingUp(props.shownBy);
  const stays = call?.operation === 'kernel.forget' ? (props.stays ?? null) : null;

  // The program that made the subject may be gone for good, so its silence never keeps the forget off.
  const isUnread =
    props.needsEveryAnswer === true &&
    plan?.unchecked.some((name) => name !== props.ranBy) === true;

  const forget = useMutation({
    mutationFn: (chosen: ForgetCall) => runOperation(press, chosen.input),
    onSuccess: (done, chosen) => {
      const value: unknown = done.kind === 'ran' ? done.value : null;

      props.onClosed();
      props.onForgotten(isRecord(value) && value['mayLeaveQuotes'] === true, chosen);
    },
  });

  return (
    <div aria-label={props.label} className={pageStyles.confirmation} role="group">
      <span>
        {props.question} {stays === null ? null : `${stays} `}
        {REPEATS_KEEP_FORGOTTEN_TEXT} {PROVIDER_KEEPS_FORGOTTEN_TEXT} {BACKUPS_KEEP_FORGOTTEN_TEXT}
      </span>
      <ForgetLines
        needsEveryAnswer={props.needsEveryAnswer === true}
        plan={plan}
        ranBy={props.ranBy ?? null}
      />
      {plan?.call === null ? (
        <p role="alert">
          nixie can't forget this, because two of its features each have their own way to do it.
          Nothing was forgotten. This is a fault in nixie.
        </p>
      ) : null}
      {isUnread ? null : (
        <button
          disabled={call === null || isCatchingUp || forget.isPending}
          onClick={() => {
            if (call !== null) {
              forget.mutate(call);
            }
          }}
          type="button"
        >
          Forget for good
        </button>
      )}
      <button disabled={forget.isPending} onClick={props.onClosed} type="button">
        Keep
      </button>
      <PressWait press={press} />
      {forget.isError ? (
        <p role="alert">{describePressError('The forget did not finish.', forget.error)}</p>
      ) : null}
    </div>
  );
}
