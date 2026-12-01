import type { ReactNode } from 'react';
import type { AttachedAudio as Attached } from '../audio/use-attached-audio';
import { formatFileSize } from '../conversation/format-file-size';
import { css } from '../styled-system/css';

export interface AttachedAudioProps {
  readonly audio: readonly Attached[];
  readonly onRemove: (id: string) => void;
}

const list = css({ display: 'flex', flexWrap: 'wrap', gap: '2' });

const item = css({
  alignItems: 'center',
  borderColor: 'border',
  borderWidth: '1px',
  display: 'flex',
  gap: '2',
  paddingInline: '2',
});

export function AttachedAudio(props: AttachedAudioProps): ReactNode {
  if (props.audio.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Attached audio" className={list}>
      {props.audio.map((attached) => (
        <li className={item} key={attached.id}>
          <span>{`${attached.file.name} · ${formatFileSize(attached.file.size)}`}</span>
          <button
            aria-label={`Remove ${attached.file.name}`}
            onClick={() => {
              props.onRemove(attached.id);
            }}
            type="button"
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}
