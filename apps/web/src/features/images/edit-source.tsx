import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildImageQuery } from './build-image-query.ts';
import { nameImage } from './name-image.ts';
import type { ImagesSearch } from './types.ts';

export interface EditSourceProps {
  // the image that an edit started from, or null for one that is no edit
  readonly imageID: string | null;
  readonly search: ImagesSearch;
}

// A link back to the image that an edit started from, also to one that is forgotten, so the chain
// of edits stays whole.
export function EditSource(props: EditSourceProps): ReactNode {
  return props.imageID === null ? null : (
    <EditSourceLink imageID={props.imageID} search={props.search} />
  );
}

interface EditSourceLinkProps {
  readonly imageID: string;
  readonly search: ImagesSearch;
}

function EditSourceLink(props: EditSourceLinkProps): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildImageQuery(nixie, props.imageID));

  // After a read that failed, the image it had before may be forgotten.
  const source = read.isError ? undefined : read.data;
  const known = source?.kind === 'forgotten' ? 'Forgotten' : 'another image';

  return (
    <div className={pageStyles.actions}>
      <span className={pageStyles.muted}>Edited from</span>
      <Link
        className={pageStyles.sectionLink}
        search={{ ...props.search, image: props.imageID }}
        to="/images"
      >
        {source?.kind === 'kept' ? nameImage(source.image) : known}
      </Link>
      {read.isError ? (
        <>
          <span role="alert">The original’s name did not load.</span>
          <Pressable
            label="Retry original"
            kind="plain"
            size="small"
            disabled={read.isFetching}
            onClick={() => {
              void read.refetch();
            }}
          />
        </>
      ) : null}
    </div>
  );
}
