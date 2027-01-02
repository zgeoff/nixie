import { Badge, ReadFailure } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface NoteImageProps {
  readonly file: string;
  readonly alt: string;
}

const picture = css({ display: 'block', maxHeight: '80dvh', maxWidth: 'full' });

// The one picture that a note can show: a file nixie stores. It keeps nothing once it leaves the
// screen, so the page asks for it again after you forget the file.
export function NoteImage(props: NoteImageProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    queryKey: ['file', props.file, 'note'],
    queryFn: () => nixie.client.openFile(props.file),
    gcTime: 0,
    retry: false,
  });

  const opened = read.data?.kind === 'opened' ? read.data.file : undefined;
  const url = useBlobURL(opened);
  const shown = url === null ? null : <img alt={props.alt} className={picture} src={url} />;

  if (read.isError) {
    return (
      <>
        {shown}
        <ReadFailure
          isRetrying={read.isFetching}
          onRetry={() => {
            void read.refetch();
          }}
          size="inline"
        >
          The picture did not load.
        </ReadFailure>
      </>
    );
  }

  if (opened === undefined && !read.isPending) {
    return <Badge tone="plain">Picture unavailable</Badge>;
  }

  return shown ?? <Badge tone="plain">Loading the picture…</Badge>;
}
