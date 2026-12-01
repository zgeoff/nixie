import type { ReactNode } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';

export interface AudioPickerProps {
  readonly onPick: (files: readonly File[]) => void;
}

const pickerButton = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  cursor: 'pointer',
  paddingBlock: '2',
  paddingInline: '3',
});

const hiddenInput = css({
  height: '1px',
  opacity: '0',
  overflow: 'hidden',
  position: 'absolute',
  width: '1px',
});

// A pick made before React listens for a change is lost, so the picker waits for hydration.
export function AudioPicker(props: AudioPickerProps): ReactNode {
  const isHydrated = useIsHydrated();

  return (
    <label className={pickerButton}>
      Audio
      <input
        accept="audio/*,.mp3,.m4a,.mp4,.wav,.ogg,.flac,.aac"
        className={hiddenInput}
        disabled={!isHydrated}
        onChange={(event) => {
          props.onPick([...(event.target.files ?? [])]);

          event.target.value = '';
        }}
        type="file"
      />
    </label>
  );
}
