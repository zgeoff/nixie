import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useInstructionsEdit } from './use-instructions-edit.ts';

export interface ResetControlProps {
  readonly prompt: string;
  readonly agentID?: string | undefined;

  // Left out, every text of yours in the prompt goes.
  readonly part?: string | undefined;
  readonly label: string;
  readonly version: number | null;
  readonly onDone: (version: number) => void;
}

// Puts the built-in text back, or takes out a part that is gone. Your words stay in the history.
export function ResetControl(props: ResetControlProps): ReactNode {
  const change = useInstructionsEdit(props.version, props.onDone);
  const edit = change.edit;

  return (
    <>
      <Pressable
        aria-label={`Reset ${props.label}`}
        label={edit.isPending ? 'Resetting…' : 'Reset'}
        kind="plain"
        size="small"
        disabled={edit.isPending}
        onClick={() => {
          edit.mutate({
            prompt: props.prompt,
            ...(props.agentID === undefined ? {} : { agentID: props.agentID }),
            ...(props.part === undefined ? {} : { part: props.part }),
            version: props.version,
            reset: true,
          });
        }}
        type="button"
      />
      <PressWait press={change.press} />
      {edit.isError ? (
        <p role="alert">{describePressError('The text was not reset.', edit.error)}</p>
      ) : null}
    </>
  );
}
