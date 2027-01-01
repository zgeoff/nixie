import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';

export interface FilePickersProps {
  readonly onPick: (files: readonly File[]) => void;
}

const row = css({ display: 'flex', flexWrap: 'wrap', gap: '2' });

// Camera opens a phone's camera at once. A computer shows its file picker there too.
export function FilePickers(props: FilePickersProps): ReactNode {
  return (
    <div className={row}>
      <FilePicker accept="image/*,.heic,.heif" isMultiple label="Photos" onPick={props.onPick} />
      <FilePicker accept="image/*" capture="environment" label="Camera" onPick={props.onPick} />
      <FilePicker
        accept="audio/*,.mp3,.m4a,.mp4,.wav,.ogg,.flac,.aac"
        label="Recording"
        onPick={props.onPick}
      />
      <FilePicker isMultiple label="File" onPick={props.onPick} />
    </div>
  );
}

interface FilePickerProps {
  readonly label: string;
  readonly accept?: string;
  readonly capture?: 'environment';
  readonly isMultiple?: boolean;
  readonly onPick: (files: readonly File[]) => void;
}

const picker = css({
  borderColor: 'borderStrong',
  borderRadius: 'full',
  borderWidth: '1px',
  cursor: 'pointer',
  alignContent: 'center',
  fontSize: 'sm',
  minHeight: { _touch: '11' },
  paddingBlock: '1',
  paddingInline: '3',
  position: 'relative',
  _hover: { backgroundColor: 'slip' },
  _focusWithin: { outlineWidth: '2px', outlineStyle: 'solid', outlineOffset: '2px' },
});

const hidden = css({
  height: '1px',
  opacity: '0',
  overflow: 'hidden',
  position: 'absolute',
  width: '1px',
});

function FilePicker(props: FilePickerProps): ReactNode {
  return (
    <label className={picker}>
      {props.label}
      <input
        accept={props.accept}
        className={hidden}
        multiple={props.isMultiple === true}
        onChange={(event) => {
          props.onPick([...(event.target.files ?? [])]);

          // so the same file can be picked again after you take it off
          event.target.value = '';
        }}
        type="file"
        {...(props.capture === undefined ? {} : { capture: props.capture })}
      />
    </label>
  );
}
