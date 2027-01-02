import { ReadFailure } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { InlineLink } from '../../system/links/inline-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildImageQuery } from './build-image-query.ts';
import { nameImage } from './name-image.ts';
import type { ImagesSearch } from './types.ts';

interface EditSourceProps {
  // the image that an edit started from
  readonly imageID: string;
  readonly search: ImagesSearch;
}

// A link back to the image that an edit started from, also to one that is forgotten, so the chain
// of edits stays whole.
export function EditSource(props: EditSourceProps): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildImageQuery(nixie, props.imageID));

  // After a read that failed, the image it had before may be forgotten.
  const source = read.isError ? undefined : read.data;
  const known = source?.kind === 'forgotten' ? 'Forgotten' : 'another image';

  return (
    <>
      <InlineLink search={{ ...props.search, image: props.imageID }} to="/images">
        {source?.kind === 'kept' ? nameImage(source.image) : known}
      </InlineLink>
      {read.isError ? (
        <ReadFailure
          isRetrying={read.isFetching}
          onRetry={() => {
            void read.refetch();
          }}
          size="inline"
        >
          Its name did not load.
        </ReadFailure>
      ) : null}
    </>
  );
}
