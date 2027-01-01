import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { Icon } from '../../../system/design/icon/icon.tsx';
import { formatFileSize } from '../../../system/files/format-file-size.ts';
import { useBlobURL } from '../../../system/utils/use-blob-url.ts';
import type { AttachedFile } from './types.ts';

export interface AttachedFilesProps {
  readonly files: readonly AttachedFile[];
  readonly onRemove: (id: string) => void;
}

const list = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  maxHeight: 'max(4rem, 18dvh)',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
});

const item = css({
  alignItems: 'center',
  backgroundColor: 'bg.card',
  borderColor: 'border',
  borderRadius: 'panelField',
  borderWidth: '1px',
  display: 'flex',
  maxWidth: 'full',
  padding: '1',
});

const takeOff = css({
  alignItems: 'center',
  borderRadius: 'round',
  color: 'text',
  cursor: 'pointer',
  display: 'flex',
  flexShrink: '0',
  height: '11',
  justifyContent: 'center',
  width: '11',
  _hover: { backgroundColor: 'bg.slip' },
  _focusVisible: { outline: '2px solid', outlineColor: 'border.focus', outlineOffset: '-2px' },
});

const name = css({ minWidth: '0', maxWidth: '48', paddingInlineStart: '2', fontSize: 'sm' });

export function AttachedFiles(props: AttachedFilesProps): ReactNode {
  if (props.files.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Attached files" className={list}>
      {props.files.map((attached) => (
        <li className={item} key={attached.id}>
          {attached.kind === 'picture' ? (
            <AttachedPicture file={attached.file} />
          ) : (
            <div className={name}>
              <p
                className={css({ truncate: true, fontWeight: 'medium' })}
                title={attached.file.name}
              >
                {attached.file.name}
              </p>
              <p className={css({ color: 'textMuted', textStyle: 'note' })}>
                {attached.kind === 'recording' ? 'Recording' : 'File'} ·{' '}
                {formatFileSize(attached.file.size)}
              </p>
            </div>
          )}
          <button
            aria-label={`Take off ${attached.file.name}`}
            className={takeOff}
            onClick={() => {
              props.onRemove(attached.id);
            }}
            type="button"
          >
            <Icon name="close" size="20" />
          </button>
        </li>
      ))}
    </ul>
  );
}

interface AttachedPictureProps {
  readonly file: File;
}

const picture = css({ borderRadius: 'lg', height: '12', objectFit: 'cover', width: '12' });

function AttachedPicture(props: AttachedPictureProps): ReactNode {
  const url = useBlobURL(props.file);

  return url === null ? null : <img alt={props.file.name} className={picture} src={url} />;
}
