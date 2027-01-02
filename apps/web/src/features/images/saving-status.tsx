import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import type { useImagesChange } from './use-images-change.ts';

interface SavingStatusProps {
  readonly saving: ReturnType<typeof useImagesChange>;

  // what to say when the change failed
  readonly children: string;
}

// What a dialog says of its change. An open dialog covers the page, so it also loads the settings
// again, and what you typed stays.
export function SavingStatus(props: SavingStatusProps): ReactNode {
  const saving = props.saving;

  return (
    <>
      <PressWait press={saving.press} />
      <PressError error={saving.error}>{props.children}</PressError>
      <ReadProblem read={saving.read}>
        The drawing settings did not load. Load them again before you save.
      </ReadProblem>
    </>
  );
}
