import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NOTEBOOK_READS } from './constants.ts';
import { formatForgetQuestion } from './format-forget-question.ts';
import type { ReadNote } from './types.ts';

export interface NoteForgetConfirmationProps {
  readonly noteID: string;

  // what the page showed when you pressed Forget; null for a note whose title it doesn't show
  readonly asked: ReadNote | null;

  // the newest version the page knows of now
  readonly newestVersion: number | null;
  readonly onClosed: () => void;
  readonly onForgotten: () => void;
}

// Forgets the whole note, at the version you were asked about, so nothing written since goes unseen.
export function NoteForgetConfirmation(props: NoteForgetConfirmationProps): ReactNode {
  const asked = props.asked;
  const press = usePress('notebook.forget', asked?.newestVersion ?? null);
  const isCatchingUp = useCatchingUp('notebook.read');
  const queryClient = useQueryClient();

  const forget = useMutation({
    mutationFn: () =>
      runForValue(press, {
        noteID: props.noteID,
        ...(asked === null ? {} : { version: asked.newestVersion }),
      }),
    onSuccess: () => {
      props.onForgotten();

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
    <ConfirmationDialog
      heading="Forget this note?"
      onDismiss={forget.isPending ? null : props.onClosed}
    >
      <div aria-label="Forget this note" className={pageStyles.stack} role="group">
        {hasChanged ? (
          <>
            <p role="alert">
              The note changed since you pressed Forget. Press Keep and read it again before you
              forget it.
            </p>
            <Pressable
              data-dialog-focus=""
              kind="plain"
              size="medium"
              label="Keep"
              disabled={forget.isPending}
              onClick={props.onClosed}
              type="button"
            />
          </>
        ) : (
          <>
            <span>
              {formatForgetQuestion(asked)} {REPEATS_KEEP_FORGOTTEN_TEXT}{' '}
              {PROVIDER_KEEPS_FORGOTTEN_TEXT} {BACKUPS_KEEP_FORGOTTEN_TEXT}
            </span>
            <ConfirmButtons
              confirmLabel="Forget for good"
              cancelLabel="Keep"
              disabled={isCatchingUp || forget.isPending}
              pending={forget.isPending}
              onCancel={props.onClosed}
              onConfirm={() => {
                forget.mutate();
              }}
            />
          </>
        )}
        <PressWait press={press} />
        {forget.isError && !hasChanged ? (
          <p role="alert">{describePressError('The forget did not finish.', forget.error)}</p>
        ) : null}
      </div>
    </ConfirmationDialog>
  );
}
