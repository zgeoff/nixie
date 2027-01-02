import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

export interface FilePickersProps {
  readonly onPick: (files: readonly File[]) => void;
}

const row = css({ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '2' });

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

const paths = {
  Photos: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l5-5 4 4 3-3 6 6M16 8v1h1V8Z',
  Camera:
    'M4 7h3l2-3h6l2 3h3q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2ZM16 13a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z',
  Recording: 'M3 10v4M7.5 6v12M12 3v18M16.5 8v8M21 10v4',
  File: 'M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM14 2v6h5M8 12h7M8 16h4',
};

interface FilePickerProps {
  readonly label: keyof typeof paths;
  readonly accept?: string;
  readonly capture?: 'environment';
  readonly isMultiple?: boolean;
  readonly onPick: (files: readonly File[]) => void;
}

const picker = css({
  alignItems: 'center',
  backgroundColor: 'bg.raised',
  borderColor: 'border.press',
  borderRadius: 'panelField',
  borderWidth: '1px',
  boxShadow: '0 2px 0 {colors.lip.plain}',
  display: 'flex',
  gap: '6px',
  cursor: 'pointer',
  textStyle: 'noteStrong',
  minHeight: '11',
  overflowWrap: 'anywhere',
  paddingBlock: '1',
  paddingInline: '6px',
  position: 'relative',
  _hover: { backgroundColor: 'bg.slip' },
  _active: { boxShadow: 'none', transform: 'translateY(2px)' },
  _focusWithin: { outline: '2px solid', outlineColor: 'border.focus', outlineOffset: '2px' },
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
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        className={css({ flexShrink: '0', color: 'link' })}
      >
        <path d={paths[props.label]} />
      </svg>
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
