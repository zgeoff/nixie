import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId } from 'react';
import { match } from 'ts-pattern';
import { Thumbnail } from '../../system/files/thumbnail.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { nameImage } from './name-image.ts';
import type { ImagesSearch, ListedImage } from './types.ts';

export interface ImageTileProps {
  readonly image: ListedImage;
  readonly onOpen: (link: HTMLAnchorElement) => void;

  // what the address holds now, which opening an image keeps
  readonly search: ImagesSearch;
}

const styles = {
  tile: css({
    display: 'flex',
    flexDirection: 'column',
    gap: '1',
    minWidth: '0',
    '&[data-pinned] > span': { color: 'text', display: 'flex', gap: '1.5', alignItems: 'center' },
    '&[data-pinned] > span:before': {
      content: '""',
      display: 'inline-block',
      width: '13px',
      height: '10px',
      flexShrink: '0',
      borderRadius: '4px',
      borderWidth: '1.5px',
      borderColor: 'border.block',
      backgroundColor: 'bright.yellow',
    },
  }),
  open: css({
    cursor: 'zoom-in',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    borderRadius: 'block',
    _focusVisible: { outline: '3px solid {colors.border.focus}', outlineOffset: '3px' },
    _hoverable: {
      _hover: { '& > span:first-child': { boxShadow: '0 0 0 3px {colors.border.slip}' } },
    },
    '& > span:first-child': {
      borderRadius: 'block',
      backgroundColor: 'bg.slip',
      display: 'grid',
      placeItems: 'center',
      gridTemplateRows: 'minmax(0,1fr)',
      overflow: 'hidden',
      color: 'text.muted',
      textStyle: 'note',
      '& > span': { height: 'full', width: 'full', backgroundColor: 'transparent' },
      '& img': { height: 'full', width: 'full', objectFit: 'cover' },
      _empty: { _after: { content: '"No preview"' } },
      aspectRatio: '4 / 3',
    },
  }),
  name: css({ textStyle: 'menuPlace', _phone: { textStyle: 'menuGroup' }, lineClamp: '3' }),
};

// One image of the grid, which opens it in full size.
export function ImageTile(props: ImageTileProps): ReactNode {
  const image = props.image;
  const label = nameImage(image);
  const marksID = useId();
  const marks = [...(image.isPinned ? ['Pinned'] : []), ...listOriginMarks(image)];

  return (
    <li aria-label={label} data-pinned={image.isPinned || undefined} className={styles.tile}>
      <Link
        aria-label={`Open ${label}`}
        className={styles.open}
        data-picture={image.imageID}
        aria-describedby={marks.length === 0 ? undefined : marksID}
        onClick={(event) => {
          if (
            event.button === 0 &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey
          ) {
            props.onOpen(event.currentTarget);
          }
        }}
        search={{ ...props.search, image: image.imageID }}
        to="/images"
      >
        <span>
          {image.fileID === null ? 'No preview' : <Thumbnail alt={label} fileID={image.fileID} />}
        </span>
        <span className={styles.name} title={label}>
          {label}
        </span>
      </Link>
      {marks.length === 0 ? null : (
        <span id={marksID} className={pageStyles.muted}>
          {marks.join(' · ')}
        </span>
      )}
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
