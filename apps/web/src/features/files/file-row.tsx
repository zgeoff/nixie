import type { OutputOf } from '@heynixie/contract';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { FILE_SUBJECT_TYPE } from './constants.ts';
import { FileOrigins } from './file-origins.tsx';
import { formatFileSize } from './format-file-size.ts';
import { SentFile } from './sent-file.tsx';

export interface FileRowProps {
  readonly file: OutputOf<'files.list'>['files'][number];

  // what a module marks it with, such as: Sent to you
  readonly mark: string | null;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

type OpenPart = 'none' | 'file' | 'forget';

// One file of the list. Its bytes load only once you open it.
export function FileRow(props: FileRowProps): ReactNode {
  const file = props.file;
  const name = file.name ?? 'A file whose record is damaged';
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('files.list');
  const [open, setOpen] = useState<OpenPart>('none');
  const next = open === 'file' ? 'none' : 'file';

  return (
    <li aria-label={name} className={pageStyles.row}>
      <span>{name}</span>
      <span className={pageStyles.muted}>
        {formatFileSize(file.bytes)} · saved <ShownTime atMs={file.savedAtMs} />
      </span>
      <FileOrigins file={file} />
      {props.mark === null ? null : <span className={pageStyles.muted}>{props.mark}</span>}
      {open === 'file' ? <SentFile file={file.file} /> : null}
      {open === 'forget' ? (
        <ForgetConfirmation
          label="Forget this file"
          onClosed={() => {
            setOpen('none');
          }}
          onForgotten={(mayLeaveQuotes) => {
            props.onForgotten(mayLeaveQuotes);
            void queryClient.invalidateQueries({ queryKey: buildOperationKey('files.list') });
          }}
          question="Forget this file for good? nixie erases its name and its bytes."
          shownBy="files.list"
          subject={{ type: FILE_SUBJECT_TYPE, id: file.file }}
        />
      ) : (
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
            onClick={() => {
              setOpen(next);
            }}
            type="button"
          >
            {open === 'file' ? 'Close' : 'Open'}
          </button>
          <button
            className={pageStyles.button}
            disabled={isCatchingUp}
            onClick={() => {
              setOpen('forget');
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
