import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { useBlobURL } from '../utils/use-blob-url.ts';
import { useIsSeen } from '../utils/use-is-seen.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

export interface ThumbnailProps {
  readonly fileID: string;

  // the name of the picture, for whoever can't see it
  readonly alt: string;

  // puts the picture in something, such as a button, once there is a picture
  readonly wrapPicture?: (picture: ReactNode) => ReactNode;
}

const frame = css({
  alignItems: 'center',
  color: 'text.muted',
  display: 'flex',
  fontSize: 'sm',
  height: 'full',
  justifyContent: 'center',
  overflow: 'hidden',
  width: 'full',
});

const picture = css({ maxHeight: 'full', maxWidth: 'full', objectFit: 'contain' });

// The small picture of a file, which fills its box and loads once it scrolls into view. It draws nothing for a file that
// has none, such as an SVG or a picture that doesn't decode. The bytes stay a blob in the page.
export function Thumbnail(props: ThumbnailProps): ReactNode {
  const nixie = useNixieClient();
  const ref = useRef<HTMLSpanElement>(null);
  const isSeen = useIsSeen(ref);

  const read = useQuery({
    queryKey: ['file', props.fileID, 'thumbnail'],
    queryFn: () => nixie.client.openFile(props.fileID, { size: 'thumbnail' }),
    enabled: isSeen,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  const picked = read.data?.kind === 'opened' ? read.data.file : undefined;
  const url = useBlobURL(picked);

  if (read.data?.kind === 'missing') {
    return null;
  }

  const waiting = read.isError || read.data?.kind === 'refused' ? 'Unavailable' : 'Loading…';
  const shown = url === null ? null : <img alt={props.alt} className={picture} src={url} />;

  return (
    <span className={frame} ref={ref}>
      {shown === null ? waiting : (props.wrapPicture?.(shown) ?? shown)}
    </span>
  );
}
