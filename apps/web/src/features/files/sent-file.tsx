import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildFileInfoKey } from './build-file-info-key.ts';
import { describeFileFailure } from './describe-file-failure.ts';
import { formatFileSize } from './format-file-size.ts';
import { ImageViewer } from './image-viewer.tsx';
import { isInlineImage } from './is-inline-image.ts';
import type { NamedFile } from './types.ts';
import { useFileDownload } from './use-file-download.ts';

export interface SentFileProps {
  readonly file: string;
}

const wrapper = css({
  alignItems: 'flex-start',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  marginTop: '1',
});

const muted = css({ color: 'textMuted', fontSize: 'sm' });

// A file a message holds: an image shows inline, and any other file is a chip that downloads on a
// click. The bytes stay a blob in the page, and the page never navigates to them.
export function SentFile(props: SentFileProps): ReactNode {
  const nixie = useNixieClient();

  const info = useQuery({
    queryKey: buildFileInfoKey(props.file),
    queryFn: () => nixie.client.act('files.open', { file: props.file }),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  if (info.isError) {
    return <span className={muted}>{`File · ${describeFileFailure(info.error)}`}</span>;
  }

  if (info.data === undefined) {
    return <span className={muted}>File · Loading…</span>;
  }

  if (info.data.kind !== 'done') {
    const failure = describeFileFailure({ kind: 'refused', result: info.data });

    return <span className={muted}>{`File · ${failure}`}</span>;
  }

  const file = { id: props.file, name: info.data.value.name };
  const label = `${file.name} · ${formatFileSize(info.data.value.bytes)}`;

  return (
    <div aria-label={`File ${file.name}`} className={wrapper} role="group">
      {isInlineImage(info.data.value.mediaType) ? (
        <InlineImage file={file} label={label} />
      ) : (
        <DownloadChip file={file} label={label} />
      )}
    </div>
  );
}

interface FileViewProps {
  readonly file: NamedFile;
  readonly label: string;
}

const inlineImage = css({
  borderColor: 'border',
  borderWidth: '1px',
  cursor: 'zoom-in',
  maxHeight: '96',
  maxWidth: 'full',
  objectFit: 'contain',
});

function InlineImage(props: FileViewProps): ReactNode {
  const nixie = useNixieClient();
  const [isOpen, setOpen] = useState(false);

  const read = useQuery({
    queryKey: ['file', props.file.id],
    queryFn: () => nixie.client.openFile(props.file.id),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  const opened = read.data?.kind === 'opened' ? read.data.file : undefined;
  const url = useBlobURL(opened);

  if (read.isError || (read.data !== undefined && read.data.kind !== 'opened')) {
    const failure = describeFileFailure(read.error ?? read.data ?? { kind: 'missing' });

    return <span className={muted}>{`${props.label} · ${failure}`}</span>;
  }

  if (url === null) {
    return <span className={muted}>{`${props.label} · Loading…`}</span>;
  }

  return (
    <>
      <button
        aria-label={`Open ${props.file.name} full size`}
        onClick={() => {
          setOpen(true);
        }}
        type="button"
      >
        <img alt={props.file.name} className={inlineImage} src={url} />
      </button>
      <span className={muted}>{props.label}</span>
      {isOpen ? (
        <ImageViewer
          alt={props.file.name}
          onClose={() => {
            setOpen(false);
          }}
          source={url}
        />
      ) : null}
    </>
  );
}

function DownloadChip(props: FileViewProps): ReactNode {
  const download = useFileDownload(props.file);

  if (download.failure !== null) {
    const failure = describeFileFailure(download.failure);

    return <span className={muted}>{`${props.label} · ${failure}`}</span>;
  }

  return (
    <button
      aria-label={`Download ${props.file.name}`}
      disabled={download.isPending}
      onClick={download.start}
      type="button"
    >
      {props.label}
    </button>
  );
}
