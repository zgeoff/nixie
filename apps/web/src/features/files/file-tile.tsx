import type { OutputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { formatFileSize } from '../../system/files/format-file-size.ts';
import { Thumbnail } from '../../system/files/thumbnail.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { FILE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { describeMediaType } from './describe-media-type.ts';
import { FileFailure } from './file-failure.tsx';
import { FileOrigins } from './file-origins.tsx';
import { FullImage } from './full-image.tsx';
import { isInlineImage } from './is-inline-image.ts';
import type { NamedFile } from './types.ts';
import { useFileDownload } from './use-file-download.ts';
import { useFileOrigins } from './use-file-origins.ts';

export interface FileTileProps {
  readonly matches: boolean;
  readonly gallery: boolean;
  readonly file: OutputOf<'files.list'>['files'][number];

  // what a module says of the file, such as "Sent to you"
  readonly mark: string | null;

  readonly onForgotten: () => void;
  readonly isOriginForgotten: boolean;
  readonly onOriginForgotten: (id: string) => void;
}

const tile = css({
  backgroundColor: 'bg.card',
  borderColor: 'border.card',
  borderRadius: 'card',
  borderWidth: 'picture',
  boxShadow: 'inset 0 0 0 0.25px {colors.border.card}',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minWidth: '0',
  padding: '4',
  '&[hidden]': { display: 'none' },
  '& [data-facts]': { flex: '1' },
});

const row = css({
  display: 'grid',
  alignItems: 'center',
  gap: { base: '3', md: '4' },
  gridTemplateColumns: { base: '3rem minmax(0,1fr)', md: '5rem minmax(0,1fr) auto' },
  minWidth: '0',
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  paddingBlock: '4',
  '&[hidden]': { display: 'none' },
  '& [data-actions]': { gridColumn: { base: '1 / -1', md: 'auto' } },
  '& [data-preview] > span:first-child': { height: { base: '3rem', md: '5rem' } },
  '& [data-preview] > span:has(img)': { borderRadius: 'panelField', backgroundColor: 'bg.slip' },
});

const stamp = css({
  display: 'grid',
  placeItems: 'center',
  gridTemplateColumns: 'minmax(0,1fr)',
  alignSelf: 'center',
  borderRadius: 'panelField',
  backgroundColor: 'bg.raised',
  borderWidth: 'thin',
  borderColor: 'border.slip',
  boxShadow: '3px 3px 0 {colors.bg.slip}',
  maxWidth: 'full',
  width: { base: '11', md: '14' },
  minHeight: { base: '12', md: '14' },
  marginInline: 'auto',
  padding: '1',
  textStyle: 'noteStrong',
  textTransform: 'uppercase',
  '& > span': { maxWidth: 'full', minWidth: '0', truncate: true },
  '&::before': {
    content: "''",
    width: '5',
    height: '1.5',
    borderRadius: 'round',
    backgroundColor: 'bright.sky',
  },
});

const nameLine = css({ textStyle: 'panelTitle', _phone: { textStyle: 'menuPlace' } });

const facts = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '1',
  minWidth: '0',
  overflowWrap: 'anywhere',
});

const actions = css({
  display: 'flex',
  alignItems: 'center',
  gap: '5',
  rowGap: '2',
  flexWrap: 'wrap',
  maxWidth: 'full',
  minWidth: '0',
  paddingBlock: '1',
  paddingInlineEnd: '2',
});

// One file of the list. Its bytes load only once you open or download it.
export function FileTile(props: FileTileProps): ReactNode {
  const file = props.file;
  const name = formatFileName(file.name);
  const named = { id: file.file, name };
  const origins = useFileOrigins(file);
  const madeWith = file.madeWith;

  const SourceControl = useWebModules().find(
    (module) => madeWith !== null && module.subjects?.types.includes(madeWith.type) === true,
  )?.SourceControl;

  const isCatchingUp = useCatchingUp('files.list');
  const [isForgetting, setForgetting] = useState(false);

  return (
    <li aria-label={name} hidden={!props.matches} className={props.gallery ? tile : row}>
      <div
        data-preview=""
        className={css({
          minWidth: '0',
          '&:empty': {
            borderRadius: 'panelField',
            backgroundColor: 'bg.slip',
            padding: '1',
            textAlign: 'center',
            textStyle: 'note',
            color: 'text.muted',
            _before: { content: '"No preview"' },
          },
        })}
      >
        {isInlineImage(file.mediaType) ? (
          <ImagePreview file={named} isVisible={props.matches} />
        ) : (
          <span aria-hidden="true" className={stamp}>
            <span>{describeMediaType(file.mediaType)}</span>
          </span>
        )}
      </div>
      <div className={facts} data-facts="">
        <div className={pageStyles.rowHeader}>
          <h2 className={nameLine}>{name}</h2>
          {props.mark === null ? null : (
            <span
              className={css({
                backgroundColor: 'bg.slip',
                paddingInline: '2',
                paddingBlock: '1',
                borderRadius: 'round',
                textStyle: 'noteStrong',
              })}
            >
              {props.mark}
            </span>
          )}
        </div>
        <span className={pageStyles.muted}>
          {describeMediaType(file.mediaType)} · {formatFileSize(file.bytes)}
        </span>
        <span className={pageStyles.muted}>
          Saved <ShownTime atMs={file.savedAtMs} />
        </span>
        <FileOrigins origins={origins} />
        {SourceControl === undefined ||
        madeWith === null ||
        props.isOriginForgotten ||
        isForgetting ? null : (
          <SourceControl
            subject={madeWith}
            shownBy="files.list"
            onForgotten={props.onOriginForgotten}
          />
        )}
      </div>
      {isForgetting ? (
        <div
          className={css({
            gridColumn: '1 / -1',
            padding: '3',
            borderRadius: 'panelField',
            backgroundColor: 'bg.slip',
          })}
        >
          <ForgetConfirmation
            label="Forget this file"
            onClosed={() => {
              setForgetting(false);
            }}
            onForgotten={props.onForgotten}
            question="Forget this file for good? nixie erases its name and its bytes."
            shownBy="files.list"
            subject={{ type: FILE_SUBJECT_TYPE, id: file.file }}
          />
        </div>
      ) : (
        <div className={actions} data-actions="">
          <Download file={named} />
          <TextAction
            disabled={isCatchingUp}
            onClick={() => {
              setForgetting(true);
            }}
            size="quiet"
          >
            Forget
          </TextAction>
        </div>
      )}
    </li>
  );
}

interface NamedFileProps {
  readonly file: NamedFile;
}

const previewButton = css({
  cursor: 'zoom-in',
  height: 'full',
  width: 'full',
  maxWidth: 'full',
  display: 'grid',
  placeItems: 'center',
  gridTemplateColumns: 'minmax(0,1fr)',
  gridTemplateRows: 'minmax(0,1fr)',
  _focusVisible: { outlineOffset: '-3px' },
});

interface ImagePreviewProps extends NamedFileProps {
  readonly isVisible: boolean;
}

function ImagePreview(props: ImagePreviewProps): ReactNode {
  // How many presses opened the image, or 0 while it is closed. A press after a failure reads the
  // image again.
  const [opening, setOpening] = useState(0);

  return (
    <>
      <Thumbnail
        alt={props.file.name}
        fileID={props.file.id}
        wrapPicture={(picture) => (
          <button
            aria-label={`Open ${props.file.name} full size`}
            className={previewButton}
            onClick={() => {
              setOpening(opening + 1);
            }}
            type="button"
          >
            {picture}
          </button>
        )}
      />
      {opening > 0 ? (
        <FullImage
          file={props.file}
          isVisible={props.isVisible}
          key={opening}
          onClose={() => {
            setOpening(0);
          }}
        />
      ) : null}
    </>
  );
}

function Download(props: NamedFileProps): ReactNode {
  const download = useFileDownload(props.file);

  return (
    <>
      <Pressable
        aria-label={`Download ${props.file.name}`}
        disabled={download.isPending}
        icon="download"
        kind="plain"
        label={download.isPending ? 'Saving…' : 'Download'}
        onClick={download.start}
        size="small"
      />
      {download.failure === null ? null : (
        <FileFailure failure={download.failure} sentence="The download did not finish." />
      )}
    </>
  );
}
