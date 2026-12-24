import type { OutputOf } from '@heynixie/contract';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { Thumbnail } from '../../system/files/thumbnail.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { CODE_RUN_SUBJECT_TYPE, FILE_SUBJECT_TYPE } from './constants.ts';
import { describeMediaType } from './describe-media-type.ts';
import { FileFailure } from './file-failure.tsx';
import { FileOrigins } from './file-origins.tsx';
import { formatFileSize } from './format-file-size.ts';
import { FullImage } from './full-image.tsx';
import { isInlineImage } from './is-inline-image.ts';
import type { NamedFile } from './types.ts';
import { useFileDownload } from './use-file-download.ts';

export interface FileTileProps {
  readonly file: OutputOf<'files.list'>['files'][number];
  readonly isSent: boolean;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

const tile = css({
  borderColor: 'border',
  borderWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  minWidth: '0',
  padding: '2',
});

const QUESTION = 'Forget this file for good? nixie erases its name and its bytes.';
const RUN_LEAVES_TEXT = 'The program stays, and so does the caption of each file it sent.';
const nameLine = css({ fontWeight: 'semibold' });

// One file of the list. Its bytes load only once you open or download it.
export function FileTile(props: FileTileProps): ReactNode {
  const file = props.file;
  const label = file.name ?? 'A file whose record is damaged';
  const isFromRun = file.madeWith?.type === CODE_RUN_SUBJECT_TYPE;
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('files.list');
  const [isForgetting, setForgetting] = useState(false);

  return (
    <li aria-label={label} className={tile}>
      {file.name !== null && isInlineImage(file.mediaType) ? (
        <ImagePreview file={{ id: file.file, name: file.name }} />
      ) : null}
      <span className={nameLine}>{label}</span>
      <span className={pageStyles.muted}>
        {describeMediaType(file.mediaType)} · {formatFileSize(file.bytes)}
      </span>
      <span className={pageStyles.muted}>
        Saved <ShownTime atMs={file.savedAtMs} />
      </span>
      <FileOrigins file={file} />
      {props.isSent ? <span className={pageStyles.muted}>Sent to you</span> : null}
      {isFromRun ? (
        <p className={pageStyles.muted}>
          Forgetting it forgets the whole code run: its output and every file it wrote.
        </p>
      ) : null}
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this file"
          onClosed={() => {
            setForgetting(false);
          }}
          onForgotten={(mayLeaveQuotes) => {
            props.onForgotten(mayLeaveQuotes);
            void queryClient.invalidateQueries({ queryKey: buildOperationKey('files.list') });
          }}
          question={isFromRun ? `${QUESTION} ${RUN_LEAVES_TEXT}` : QUESTION}
          shownBy="files.list"
          subject={{ type: FILE_SUBJECT_TYPE, id: file.file }}
        />
      ) : (
        <div className={pageStyles.actions}>
          {file.name === null ? null : <Download file={{ id: file.file, name: file.name }} />}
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

// The thumbnail draws nothing for an image that doesn't decode, and then no button is left to press.
const previewButton = css({ cursor: 'zoom-in', display: 'block', _empty: { display: 'none' } });

function ImagePreview(props: NamedFileProps): ReactNode {
  // How many presses opened the image, or 0 while it is closed. A press after a failure reads the
  // image again.
  const [opening, setOpening] = useState(0);

  return (
    <>
      <button
        aria-label={`Open ${props.file.name} full size`}
        className={previewButton}
        onClick={() => {
          setOpening(opening + 1);
        }}
        type="button"
      >
        <Thumbnail alt={props.file.name} file={props.file.id} />
      </button>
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
