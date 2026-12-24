import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { ForgetLines } from '../../system/forget/forget-lines.tsx';
import { useForgetPlan } from '../../system/forget/use-forget-plan.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface NoteForgetConfirmationProps {
  readonly noteID: string;

  // the version shown when the owner opened the confirmation
  readonly version: number;
  readonly onClosed: () => void;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

// Forgets the note at the version the owner reads, so nothing written since goes unseen.
export function NoteForgetConfirmation(props: NoteForgetConfirmationProps): ReactNode {
  const press = usePress('notebook.forget', props.version);
  const isCatchingUp = useCatchingUp('notebook.read');
  const queryClient = useQueryClient();
  const plan = useForgetPlan({ type: 'notebook.note', id: props.noteID }).data;

  const forget = useMutation({
    mutationFn: (version: number) => runForValue(press, { noteID: props.noteID, version }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('notebook.list') });
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('notebook.find') });

      match(result)
        .with({ kind: 'stale' }, () => {
          void queryClient.invalidateQueries({ queryKey: buildOperationKey('notebook.read') });
          void queryClient.invalidateQueries({ queryKey: buildOperationKey('notebook.versions') });
        })
        .otherwise((gone) => {
          props.onForgotten(gone.kind === 'forgotten' && gone.mayLeaveQuotes === true);
        });
    },
  });

  return (
    <div aria-label="Forget this note" className={pageStyles.confirmation} role="group">
      <span>
        Forget this note for good at version {props.version}? It goes with all its versions and
        links. {REPEATS_KEEP_FORGOTTEN_TEXT} {BACKUPS_KEEP_FORGOTTEN_TEXT}
      </span>
      <ForgetLines plan={plan} />
      <button
        disabled={plan === undefined || isCatchingUp || forget.isPending}
        onClick={() => {
          forget.mutate(props.version);
        }}
        type="button"
      >
        Forget for good
      </button>
      <button disabled={forget.isPending} onClick={props.onClosed} type="button">
        Keep
      </button>
      <PressWait press={press} />
      {forget.isError ? (
        <p role="alert">{describePressError('The forget did not finish.', forget.error)}</p>
      ) : null}
      {forget.data?.kind === 'stale' ? (
        <p role="alert">
          The note changed to version {forget.data.version} since you opened this, so nothing was
          forgotten. Read it again before you forget it.
        </p>
      ) : null}
    </div>
  );
}
