import { ErrorNote, Inline, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { pickStaleVersion } from './pick-stale-version.ts';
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
    <Inline>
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
      />
      <PressWait press={change.press} />
      {edit.isError && pickStaleVersion(edit.error) !== null ? (
        <ErrorNote>
          This text changed since the page read it, so nothing was reset. Press Reset again to reset
          the newer text.
        </ErrorNote>
      ) : (
        <PressError error={edit.error}>The text was not reset.</PressError>
      )}
    </Inline>
  );
}
