import { ConfirmDialog, ErrorNote } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalCode } from '../../system/act/read-refusal-code.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';

interface EndMandateDialogProps {
  readonly mandate: string;
  readonly title: string;

  // while the page may show an old list of mandates
  readonly isOff: boolean;
  readonly onClose: () => void;

  // takes the rules that stayed in force
  readonly onEnded: ((kept: readonly string[]) => void) | undefined;
}

export function EndMandateDialog(props: EndMandateDialogProps): ReactNode {
  const queryClient = useQueryClient();
  const press = usePress('rules.end-mandate', props.mandate);

  const end = useMutation({
    mutationFn: () => runForValue(press, { mandate: props.mandate }),
    onSuccess: (result) => {
      props.onEnded?.(result.kept);
      props.onClose();
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list-standing') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
      ]),
  });

  return (
    <ConfirmDialog
      cancelLabel="Keep"
      confirmLabel="End mandate"
      heading="End this mandate?"
      isDisabled={props.isOff || end.isPending}
      isPending={end.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        end.mutate();
      }}
      status={
        <>
          <PressWait press={press} />
          {end.isError ? <ErrorNote>{describeEndError(end.error)}</ErrorNote> : null}
        </>
      }
    >
      Ending “{props.title}” retires its unchanged rules. Rules changed since it started or that
      nixie can’t read stay in force.
    </ConfirmDialog>
  );
}

function describeEndError(error: unknown): string {
  return match(readRefusalCode(error))
    .with('ended', () => 'This mandate has already ended.')
    .with('missing', () => 'nixie has no such mandate any more.')
    .otherwise(() => describePressError('The mandate did not end.', error));
}
