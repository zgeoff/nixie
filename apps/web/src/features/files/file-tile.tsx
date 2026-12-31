import type { OutputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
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
  readonly file: OutputOf<'files.list'>['files'][number];

  // what a module says of the file, such as "Sent to you"
  readonly mark: string | null;

  readonly onForgotten: () => void;
  readonly isOriginForgotten: boolean;
  readonly onOriginForgotten: (id: string) => void;
}

const tile = css({
  backgroundColor: 'surface',
  borderRadius: '2xl',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minWidth: '0',
  padding: '4',
  '& > div:last-child': { marginTop: 'auto', paddingTop: '2' },
});

const nameLine = css({ fontFamily: 'name', fontSize: 'lg', fontWeight: 'semibold' });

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
    <li aria-label={name} className={tile}>
      {isInlineImage(file.mediaType) ? <ImagePreview file={named} /> : null}
      <span className={nameLine}>{name}</span>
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
      {props.mark === null ? null : <span className={pageStyles.muted}>{props.mark}</span>}
      {isForgetting ? (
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
      ) : (
        <div className={pageStyles.actions}>
          <Download file={named} />
          <button
            className={pageStyles.button}
            disabled={isCatchingUp}
            onClick={() => {
              setForgetting(true);
            }}
            type="button"
          >
            Forget
          </button>
        </div>
      )}
    </li>
  );
}

interface NamedFileProps {
  readonly file: NamedFile;
}

const previewButton = css({ cursor: 'zoom-in', height: 'full', maxWidth: 'full' });

function ImagePreview(props: NamedFileProps): ReactNode {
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
      <button
        aria-label={`Download ${props.file.name}`}
        className={pageStyles.button}
        disabled={download.isPending}
        onClick={download.start}
        type="button"
      >
        Download
      </button>
      {download.failure === null ? null : (
        <FileFailure failure={download.failure} sentence="The download did not finish." />
      )}
    </>
  );
}
