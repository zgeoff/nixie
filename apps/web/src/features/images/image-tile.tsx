import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { Thumbnail } from '../../system/files/thumbnail.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { nameImage } from './name-image.ts';
import type { ImagesSearch, ListedImage } from './types.ts';

export interface ImageTileProps {
  readonly image: ListedImage;

  // what the address holds now, which opening an image keeps
  readonly search: ImagesSearch;
}

const styles = {
  tile: css({
    borderColor: 'border.hairline',
    borderWidth: '1px',
    borderRadius: 'panel',
    backgroundColor: 'bg.card',
    _hover: { borderColor: 'border.slip' },
    _focusWithin: { borderColor: 'border.focus' },
    display: 'flex',
    flexDirection: 'column',
    gap: '1',
    minWidth: '0',
    padding: '2',
  }),
  open: css({
    cursor: 'zoom-in',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    borderRadius: 'block',
    '& > span:first-child:not(:only-child)': {
      borderRadius: 'block',
      backgroundColor: 'bg.slip',
      height: 'auto',
      aspectRatio: '4 / 3',
    },
  }),
  name: css({ textStyle: 'menuPlace', _phone: { textStyle: 'menuGroup' }, lineClamp: '3' }),
};

// One image of the grid, which opens it in full size.
export function ImageTile(props: ImageTileProps): ReactNode {
  const image = props.image;
  const label = nameImage(image);
  const marks = [...(image.isPinned ? ['Pinned'] : []), ...listOriginMarks(image)];

  return (
    <li aria-label={label} className={styles.tile}>
      <Link
        aria-label={`Open ${label}`}
        className={styles.open}
        search={{ ...props.search, image: image.imageID }}
        to="/images"
      >
        {image.fileID === null ? null : <Thumbnail alt={label} fileID={image.fileID} />}
        <span className={styles.name} title={label}>
          {label}
        </span>
      </Link>
      {marks.length === 0 ? null : <span className={pageStyles.muted}>{marks.join(' · ')}</span>}
    </li>
  );
}

function listOriginMarks(image: ListedImage): readonly string[] {
  return match(image.origin)
    .with('drawn', () => (image.fromImageID === null ? [] : ['Edit']))
    .with('file', () => ['Imported file'])
    .with('photo', () => ['Imported photo'])
    .exhaustive();
}
