import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { useBlobURL } from '../../../system/utils/use-blob-url.ts';
import type { AttachedFile } from './types.ts';

export interface AttachedFilesProps {
  readonly files: readonly AttachedFile[];
  readonly onRemove: (id: string) => void;
}

const list = css({ display: 'flex', flexWrap: 'wrap', gap: '2' });

const item = css({
  alignItems: 'center',
  borderColor: 'border',
  borderWidth: '1px',
  display: 'flex',
  gap: '2',
  paddingInlineEnd: '2',
});

const name = css({ maxWidth: '48', paddingInlineStart: '2', truncate: true });

// Each picture small and each recording by its name, with a button that takes it off again.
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
            <span className={name}>{attached.file.name}</span>
          )}
          <button
            aria-label={`Take off ${attached.file.name}`}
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

interface AttachedPictureProps {
  readonly file: File;
}

const picture = css({ height: '16', objectFit: 'cover', width: '16' });

function AttachedPicture(props: AttachedPictureProps): ReactNode {
  const url = useBlobURL(props.file);

  return url === null ? null : <img alt={props.file.name} className={picture} src={url} />;
}
