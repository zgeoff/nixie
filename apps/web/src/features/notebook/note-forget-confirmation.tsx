import { ConfirmDialog, Dialog, Pressable } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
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

  // nothing is under way while the page offers the passkey button
  const isBusy = forget.isPending && press.openSheet === null;

  if (asked !== null && asked.newestVersion !== props.newestVersion) {
    return (
      <Dialog
        footer={
          <Pressable
            data-dialog-focus=""
            disabled={isBusy}
            kind="plain"
            label="Keep"
            onClick={props.onClosed}
            size="medium"
          />
        }
        heading="Forget this note?"
        onDismiss={isBusy ? null : props.onClosed}
      >
        <p role="alert">
          The note changed since you pressed Forget. Press Keep and read it again before you forget
          it.
        </p>
      </Dialog>
    );
  }

  return (
    <ConfirmDialog
      cancelLabel="Keep"
      confirmLabel="Forget for good"
      heading="Forget this note?"
      isDisabled={isCatchingUp || forget.isPending}
      isPending={isBusy}
      onCancel={props.onClosed}
      onConfirm={() => {
        forget.mutate();
      }}
      status={
        <>
          <PressWait press={press} />
          <PressError error={forget.error}>The forget did not finish.</PressError>
        </>
      }
    >
      {formatForgetQuestion(asked)} {REPEATS_KEEP_FORGOTTEN_TEXT} {PROVIDER_KEEPS_FORGOTTEN_TEXT}{' '}
      {BACKUPS_KEEP_FORGOTTEN_TEXT}
    </ConfirmDialog>
  );
}
