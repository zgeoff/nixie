import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { useBlobURL } from '../utils/use-blob-url.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { formatFileLine } from './format-file-line.ts';
import type { QuestionField } from './types.ts';

type FileField = Extract<QuestionField, { readonly file: unknown }>;

export interface QuestionImageProps {
  readonly field: FileField;
}

// The types that nixie serves as pictures.
const PICTURE_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

// A stored file on a card. A picture shows scaled to the card, with a ring at the point that the action
// names. Any other file shows by its name, and so does a picture that was forgotten or can't load.
export function QuestionImage(props: QuestionImageProps): ReactNode {
  const isPicture = PICTURE_TYPES.has(props.field.facts?.type ?? '');

  return isPicture ? <LoadedImage field={props.field} /> : formatFileLine(props.field);
}

// The same height before and after the picture loads, so it never moves the buttons below it.
const frame = css({ alignItems: 'center', display: 'flex', height: '20rem' });
const picture = css({ position: 'relative' });
const image = css({ borderWidth: '1px', maxHeight: '20rem', maxWidth: 'full' });

// Two rings, so one of them shows on any colour.
const ring = css({
  borderColor: 'white',
  borderRadius: 'full',
  borderWidth: '3px',
  height: '8',
  outline: '3px solid black',
  position: 'absolute',
  transform: 'translate(-50%, -50%)',
  width: '8',
});

function LoadedImage(props: QuestionImageProps): ReactNode {
  const nixie = useNixieClient();
  const fileID = props.field.file.id;
  const point = props.field.point;

  const read = useQuery({
    queryKey: ['file', fileID],
    queryFn: () => nixie.client.openFile(fileID),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  const opened = read.data?.kind === 'opened' ? read.data.file : undefined;

  // what nixie served, whatever the card says of the file
  const served = PICTURE_TYPES.has(opened?.type ?? '') ? opened : undefined;
  const url = useBlobURL(served);
  const line = formatFileLine(props.field);

  if (url === null) {
    return <div className={frame}>{line}</div>;
  }

  return (
    <div className={frame}>
      <div className={picture}>
        <img alt={line} className={image} src={url} />
        {point === undefined ? null : (
          <span
            aria-hidden="true"
            className={ring}
            data-ring
            style={{ left: `${String(point.x * 100)}%`, top: `${String(point.y * 100)}%` }}
          />
        )}
      </div>
    </div>
  );
}
