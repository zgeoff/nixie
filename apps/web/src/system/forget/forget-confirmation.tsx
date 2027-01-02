import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { ConfirmButtons } from '../design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../design/confirmation-dialog/confirmation-dialog.tsx';
import { describePressError } from '../errors/describe-press-error.ts';
import { buildFileInfoKey } from '../files/build-file-info-key.ts';
import { dropFileBytes } from '../files/drop-file-bytes.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import type { ForgetCall, SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { FILE_SUBJECT_TYPE } from '../subjects/constants.ts';
import type { OperationName } from '../types.ts';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from './constants.ts';

export interface ForgetConfirmationProps {
  readonly subject: SubjectRef;

  // names the group, such as: Forget this message
  readonly label: string;

  // asks, and says what goes, such as: Forget this message for good? nixie erases its text.
  readonly question: string;
  readonly otherRecords?: string;

  readonly call?: ForgetCall;

  // the read that showed the subject, which keeps the forget off while it may be old
  readonly shownBy: OperationName;
  readonly onClosed: () => void;

  readonly onForgotten: () => void;
  readonly onRefused?: (refusal: unknown) => void;
}

export function ForgetConfirmation(props: ForgetConfirmationProps): ReactNode {
  const queryClient = useQueryClient();

  const owner = useWebModules().find(
    (module) => module.subjects?.types.includes(props.subject.type) === true,
  );

  const call: ForgetCall = props.call ??
    owner?.forgets?.(props.subject) ?? {
      operation: 'kernel.forget',
      input: { subject: props.subject },
    };

  const press = usePress(call.operation, props.subject.id);
  const isCatchingUp = useCatchingUp(props.shownBy);

  const forget = useMutation({
    mutationFn: (chosen: ForgetCall) => runOperation(press, chosen.input),
    onError: (error) => {
      if (error instanceof ActionFailureError && error.result.kind === 'refused') {
        props.onRefused?.(error.result.refusal);
      }
    },
    onSuccess: () => {
      if (props.subject.type === FILE_SUBJECT_TYPE) {
        dropFileBytes(queryClient, props.subject.id);
        void queryClient.resetQueries({ queryKey: buildFileInfoKey(props.subject.id) });
      }

      props.onClosed();
      props.onForgotten();
    },
  });

  return (
    <ConfirmationDialog
      heading={`${props.label}?`}
      onDismiss={forget.isPending ? null : props.onClosed}
    >
      <div aria-label={props.label} className={pageStyles.stack} role="group">
        <span>
          {props.question} {props.otherRecords ?? 'Other records and past conversations stay.'}{' '}
          {BACKUPS_KEEP_FORGOTTEN_TEXT}
        </span>
        <ConfirmButtons
          cancelLabel="Keep"
          confirmLabel="Forget for good"
          disabled={isCatchingUp || forget.isPending}
          pending={forget.isPending}
          onCancel={props.onClosed}
          onConfirm={() => {
            forget.mutate(call);
          }}
        />
        <PressWait press={press} />
        {forget.isError ? (
          <p role="alert">{describePressError('The forget did not finish.', forget.error)}</p>
        ) : null}
      </div>
    </ConfirmationDialog>
  );
}
