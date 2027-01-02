import type { OutputOf } from '@heynixie/contract';
import {
  ActionMenu,
  Badge,
  Inline,
  ListHeading,
  Pressable,
  ReadFailure,
  Row,
} from '@heynixie/design-system';
import { css, cva } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { formatFileSize } from '../../system/files/format-file-size.ts';
import { Thumbnail } from '../../system/files/thumbnail.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { FILE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { describeMediaType } from './describe-media-type.ts';
import { FileFailure } from './file-failure.tsx';
import { FileOrigins } from './file-origins.tsx';
import { FullImage } from './full-image.tsx';
import { isInlineImage } from './is-inline-image.ts';
import { PictureButton } from './picture-button.tsx';
import { useFileDownload } from './use-file-download.ts';
import { useFileOrigins } from './use-file-origins.ts';

export interface FileTileProps {
  readonly matches: boolean;
  readonly gallery: boolean;
  readonly file: OutputOf<'files.list'>['files'][number];

  // what a module says of the file, such as "Sent to you"
  readonly mark: string | null;

  readonly onForgotten: () => void;
}

const tile = css({
  backgroundColor: 'bg.card',
  borderColor: 'border.card',
  borderRadius: 'card',
  borderWidth: 'picture',
  color: 'text.muted',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minWidth: '0',
  padding: '4',
  textStyle: 'note',
  '&[hidden]': { display: 'none' },
  '& h2': { color: 'text' },
  '& > :last-child': { marginTop: 'auto' },
});

const preview = cva({
  base: {
    borderRadius: 'panelField',
    color: 'text.muted',
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gridTemplateRows: 'minmax(0, 1fr)',
    overflow: 'hidden',
    placeItems: 'center',
    textStyle: 'noteStrong',
    textTransform: 'uppercase',
    '& > span': {
      backgroundColor: 'bg.slip',
      height: 'full',
      textTransform: 'none',
      width: 'full',
    },
    '& button': { height: 'full', width: 'full' },
    _empty: { backgroundColor: 'bg.slip', _before: { content: 'attr(data-type)' } },
  },
  variants: {
    isLarge: {
      false: {
        height: '12',
        width: '12',

        // too small for the words of a picture that waits
        '& > span': { fontSize: '0' },
        '& img': { height: 'full', objectFit: 'cover', width: 'full' },
      },
      true: { height: '9rem' },
    },
  },
});

// One file of the list. Its bytes load only once you open or download it.
export function FileTile(props: FileTileProps): ReactNode {
  const file = props.file;
  const name = formatFileName(file.name);
  const named = { id: file.file, name };
  const found = useFileOrigins(file);
  const download = useFileDownload(named);
  const isCatchingUp = useCatchingUp('files.list');
  const [isForgetting, setForgetting] = useState(false);

  // How many presses opened the image, or 0 while it is closed. A press after a failure reads the
  // image again.
  const [opening, setOpening] = useState(0);

  const picture = (
    <div className={preview({ isLarge: props.gallery })} data-type={pickExtension(name)}>
      {isInlineImage(file.mediaType) ? (
        <Thumbnail
          alt={name}
          fileID={file.file}
          wrapPicture={(shown) => (
            <PictureButton
              name={name}
              onOpen={() => {
                setOpening(opening + 1);
              }}
            >
              {shown}
            </PictureButton>
          )}
        />
      ) : null}
    </div>
  );

  const mark = props.mark === null ? null : <Badge tone="plain">{props.mark}</Badge>;

  const facts = (
    <>
      <p>
        {describeMediaType(file.mediaType)} · {formatFileSize(file.bytes)} · Saved{' '}
        <ShownTime atMs={file.savedAtMs} />
      </p>
      <FileOrigins origins={found.origins} />
      {found.read.isError ? (
        <ReadFailure
          isRetrying={found.read.isFetching}
          onRetry={() => {
            found.read.refetch();
          }}
          size="inline"
        >
          Its source did not load.
        </ReadFailure>
      ) : null}
    </>
  );

  const actions = (
    <>
      <Pressable
        aria-label={`Download ${name}`}
        disabled={download.isPending}
        aria-busy={download.isPending}
        icon="download"
        kind="plain"
        shape="round"
        onClick={download.start}
        size="small"
      />
      <ActionMenu
        label={`Actions for ${name}`}
        items={[
          {
            label: 'Forget',
            disabled: isCatchingUp,
            onSelect: () => {
              setForgetting(true);
            },
          },
        ]}
      />
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this file"
          onClosed={() => {
            setForgetting(false);
          }}
          onForgotten={props.onForgotten}
          question={`This erases “${name}” and its contents.`}
          shownBy="files.list"
          subject={{ type: FILE_SUBJECT_TYPE, id: file.file }}
        />
      ) : null}
    </>
  );

  const below =
    download.failure === null && opening === 0 ? null : (
      <>
        {download.failure === null ? null : (
          <FileFailure failure={download.failure} sentence="The download did not finish." />
        )}
        {opening === 0 ? null : (
          <FullImage
            file={named}
            isVisible={props.matches}
            key={opening}
            onClose={() => {
              setOpening(0);
            }}
          />
        )}
      </>
    );

  return props.gallery ? (
    <li aria-label={name} className={tile} hidden={!props.matches}>
      {picture}
      <ListHeading detail={mark} size="group" title={name} />
      <div>{facts}</div>
      {below}
      <Inline>{actions}</Inline>
    </li>
  ) : (
    <Row
      aria-label={name}
      end={actions}
      facts={facts}
      hidden={!props.matches}
      lead={picture}
      mark={mark}
      title={name}
      titleLevel={2}
    >
      {below}
    </Row>
  );
}

// The end of a name, which is what most people know a file's type by.
function pickExtension(name: string): string {
  return /\.(?<extension>[a-z0-9]{1,5})$/iu.exec(name)?.groups?.['extension'] ?? 'file';
}
