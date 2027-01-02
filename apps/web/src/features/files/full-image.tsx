import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileFailure } from './file-failure.tsx';
import { ImageViewer } from './image-viewer.tsx';
import type { NamedFile } from './types.ts';

export interface FullImageProps {
  readonly file: NamedFile;
  readonly isVisible: boolean;
  readonly onClose: () => void;
}

// An image in full size over the page, once its bytes are here.
export function FullImage(props: FullImageProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    queryKey: ['file', props.file.id],
    queryFn: () => nixie.client.openFile(props.file.id),

    // the next press reads an image that did not open again
    staleTime: (query) => (query.state.data?.kind === 'opened' ? Number.POSITIVE_INFINITY : 0),
    retry: false,
  });

  const opened = read.data?.kind === 'opened' ? read.data.file : undefined;
  const displayed = props.isVisible ? opened : undefined;
  const url = useBlobURL(displayed);
  const refused = read.data !== undefined && read.data.kind !== 'opened' ? read.data : null;
  const failure = read.error ?? refused;

  // A modal dialog would open over the search even inside a hidden row.
  if (!props.isVisible) {
    return null;
  }

  if (failure !== null) {
    return <FileFailure failure={failure} sentence="The image did not open." />;
  }

  return url === null || opened === undefined ? (
    <span className={pageStyles.muted} role="status">
      Opening…
    </span>
  ) : (
    <ImageViewer file={opened} alt={props.file.name} onClose={props.onClose} source={url} />
  );
}
