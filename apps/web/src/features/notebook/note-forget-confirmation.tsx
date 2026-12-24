import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { ForgetLines } from '../../system/forget/forget-lines.tsx';
import { useForgetPlan } from '../../system/forget/use-forget-plan.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NOTEBOOK_READS, NOTE_SUBJECT_TYPE } from './constants.ts';
import { formatForgetQuestion } from './format-forget-question.ts';
import type { ReadNote } from './types.ts';

export interface NoteForgetConfirmationProps {
  readonly noteID: string;

  // what the page showed when you pressed Forget; null for a note whose title it doesn't show
  readonly asked: ReadNote | null;

  // the newest version the page knows of now
  readonly newestVersion: number | null;
  readonly onClosed: () => void;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

// Forgets the whole note, at the version you were asked about, so nothing written since goes unseen.
export function NoteForgetConfirmation(props: NoteForgetConfirmationProps): ReactNode {
  const asked = props.asked;
  const press = usePress('notebook.forget', asked?.newestVersion ?? null);
  const isCatchingUp = useCatchingUp('notebook.read');
  const queryClient = useQueryClient();
  const plan = useForgetPlan({ type: NOTE_SUBJECT_TYPE, id: props.noteID }).data;

  const forget = useMutation({
    mutationFn: () =>
      runForValue(press, {
        noteID: props.noteID,
        ...(asked === null ? {} : { version: asked.newestVersion }),
      }),
    onSuccess: (result) => {
      props.onForgotten(result.mayLeaveQuotes === true);

      // each of them can hold its title or its text
      for (const operation of NOTEBOOK_READS) {
        queryClient.removeQueries({ queryKey: buildOperationKey(operation) });
      }
    },

    // The note may have changed, or gone, since the page read it.
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('notebook.read') });
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('notebook.versions') });
    },
  });

  const hasChanged = asked !== null && asked.newestVersion !== props.newestVersion;

  return (
    <div aria-label="Forget this note" className={pageStyles.confirmation} role="group">
      {hasChanged ? (
        <p role="alert">
          The note changed since you pressed Forget. Press Keep and read it again before you forget
          it.
        </p>
      ) : (
        <>
          <span>
            {formatForgetQuestion(asked)} {REPEATS_KEEP_FORGOTTEN_TEXT}{' '}
            {PROVIDER_KEEPS_FORGOTTEN_TEXT} {BACKUPS_KEEP_FORGOTTEN_TEXT}
          </span>
          <ForgetLines plan={plan} />
          <button
            disabled={plan === undefined || isCatchingUp || forget.isPending}
            onClick={() => {
              forget.mutate();
            }}
            type="button"
          >
            Forget for good
          </button>
        </>
      )}
      <button disabled={forget.isPending} onClick={props.onClosed} type="button">
        Keep
      </button>
      <PressWait press={press} />
      {forget.isError && !hasChanged ? (
        <p role="alert">{describePressError('The forget did not finish.', forget.error)}</p>
      ) : null}
    </div>
  );
}
