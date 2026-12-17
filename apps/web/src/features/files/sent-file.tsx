import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import type { AttachedFile } from '../../system/modules/types.ts';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';
import { describeFileFailure } from './describe-file-failure.ts';
import { formatFileSize } from './format-file-size.ts';
import { ImageViewer } from './image-viewer.tsx';

export interface SentFileProps {
  readonly file: AttachedFile;
}

// The types nixie serves as themselves. nixie serves every other file as a download.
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

// A file nixie sent on a message: an image shows inline, and any other file is a chip that
// downloads. The bytes stay a blob in the page, and the page never navigates to them.
export function SentFile(props: SentFileProps): ReactNode {
  const file = props.file;
  const label = `${file.name} · ${formatFileSize(file.bytes)}`;

  return (
    <div aria-label={`File ${file.name}`} className={wrapper} role="group">
      {inlineTypes.has(file.mediaType) ? (
        <InlineImage file={file} label={label} />
      ) : (
        <DownloadChip file={file} label={label} />
      )}
    </div>
  );
}

interface FileViewProps {
  readonly file: AttachedFile;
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

const muted = css({ color: 'textMuted', fontSize: 'sm' });

function InlineImage(props: FileViewProps): ReactNode {
  const nixie = useNixieClient();
  const [isOpen, setOpen] = useState(false);

  const read = useQuery({
    queryKey: ['file', props.file.file],
    queryFn: () => nixie.client.download('code.read-file', { file: props.file.file }),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  const url = useBlobURL(read.data);

  if (read.isError) {
    return <span className={muted}>{`${props.label} · ${describeFileFailure(read.error)}`}</span>;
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
  const nixie = useNixieClient();

  const download = useMutation({
    mutationFn: async () => {
      const blob = await nixie.client.download('code.read-file', { file: props.file.file });

      writeBlobDownload(blob, props.file.name);
    },
  });

  if (download.isError) {
    return (
      <span className={muted}>{`${props.label} · ${describeFileFailure(download.error)}`}</span>
    );
  }

  return (
    <button
      aria-label={`Download ${props.file.name}`}
      disabled={download.isPending}
      onClick={() => {
        download.mutate();
      }}
      type="button"
    >
      {props.label}
    </button>
  );
}
