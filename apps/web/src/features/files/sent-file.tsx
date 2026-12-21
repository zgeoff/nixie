import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';
import { describeFileFailure } from './describe-file-failure.ts';
import { formatFileSize } from './format-file-size.ts';
import { ImageViewer } from './image-viewer.tsx';

export interface SentFileProps {
  readonly file: string;
}

// The types nixie serves as themselves. nixie serves every other file as bytes to download.
const inlineTypes: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

const wrapper = css({
  alignItems: 'flex-start',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  marginTop: '1',
});

const muted = css({ color: 'textMuted', fontSize: 'sm' });

// A file a message holds: an image shows inline, and any other file is a chip that downloads. The
// page fetches the bytes once, keeps them as a blob, and never navigates to them.
export function SentFile(props: SentFileProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    queryKey: ['file', props.file],
    queryFn: () => nixie.client.openFile(props.file),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  if (read.isError) {
    return <span className={muted}>{`File · ${describeFileFailure(read.error)}`}</span>;
  }

  if (read.data === undefined) {
    return <span className={muted}>File · Loading…</span>;
  }

  if (read.data.kind !== 'opened') {
    return <span className={muted}>{`File · ${describeFileFailure(read.data)}`}</span>;
  }

  const file = read.data.file;
  const label = `${file.name} · ${formatFileSize(file.size)}`;

  return (
    <div aria-label={`File ${file.name}`} className={wrapper} role="group">
      {inlineTypes.has(file.type) ? (
        <InlineImage file={file} label={label} />
      ) : (
        <DownloadChip file={file} label={label} />
      )}
    </div>
  );
}

interface FileViewProps {
  readonly file: File;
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
  const [isOpen, setOpen] = useState(false);
  const url = useBlobURL(props.file);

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
  return (
    <button
      aria-label={`Download ${props.file.name}`}
      onClick={() => {
        writeBlobDownload(props.file, props.file.name);
      }}
      type="button"
    >
      {props.label}
    </button>
  );
}
