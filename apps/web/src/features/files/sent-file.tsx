import type { OpenedFile } from '@heynixie/contract';
import { Loading, Note, Pressable, ReadFailure } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { formatFileSize } from '../../system/files/format-file-size.ts';
import { useFileInfo } from '../../system/files/use-file-info.ts';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { describeFileFailure } from './describe-file-failure.ts';
import { ImageViewer } from './image-viewer.tsx';
import { isInlineImage } from './is-inline-image.ts';
import { PictureButton } from './picture-button.tsx';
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
  maxWidth: 'full',
  minWidth: '0',
  overflowWrap: 'anywhere',
});

// A file a message holds: an image shows inline, and any other file is a chip that downloads on a
// click. The bytes stay a blob in the page, and the page never navigates to them.
export function SentFile(props: SentFileProps): ReactNode {
  const info = useFileInfo(props.file);

  if (info.data === undefined && !info.isError) {
    return <Loading>File · Loading…</Loading>;
  }

  if (info.data?.kind !== 'done') {
    return (
      <FileUnavailable
        failure={info.error ?? { kind: 'refused', result: info.data }}
        isRetrying={info.isFetching}
        label="File"
        onRetry={() => {
          void info.refetch();
        }}
        retryLabel="Try again"
      />
    );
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

interface FileUnavailableProps {
  readonly label: string;
  readonly failure: OpenedFile | Error;
  readonly retryLabel: string;
  readonly isRetrying?: boolean;
  readonly onRetry: () => void;
}

// A file that gave no bytes. A forgotten one offers no second try, because none can help.
function FileUnavailable(props: FileUnavailableProps): ReactNode {
  const reason = describeFileFailure(props.failure);

  return (
    <ReadFailure
      isRetrying={props.isRetrying === true}
      onRetry={reason === 'Forgotten' ? undefined : props.onRetry}
      retryLabel={props.retryLabel}
      size="inline"
    >
      {`${props.label} · ${reason}`}
    </ReadFailure>
  );
}

interface FileViewProps {
  readonly file: NamedFile;
  readonly label: string;
}

const inlineImage = css({
  borderRadius: 'panelField',
  borderColor: 'border.slip',
  borderWidth: '1px',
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
  const failure = read.error ?? (opened === undefined ? read.data : undefined);

  const problem =
    failure === undefined ? null : (
      <FileUnavailable
        failure={failure}
        isRetrying={read.isFetching}
        label={props.label}
        onRetry={() => {
          void read.refetch();
        }}
        retryLabel="Retry image"
      />
    );

  if (url === null || opened === undefined) {
    return problem ?? <Loading>{`${props.label} · Loading…`}</Loading>;
  }

  return (
    <>
      <PictureButton
        name={props.file.name}
        onOpen={() => {
          setOpen(true);
        }}
      >
        <img alt={props.file.name} className={inlineImage} src={url} />
      </PictureButton>
      {problem ?? <Note>{props.label}</Note>}
      {isOpen ? (
        <ImageViewer
          file={opened}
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

  return download.failure === null ? (
    <Pressable
      aria-label={`Download ${props.label}`}
      disabled={download.isPending}
      icon="download"
      kind="plain"
      label={props.label}
      onClick={download.start}
      size="small"
      title={props.label}
    />
  ) : (
    <FileUnavailable
      failure={download.failure}
      label={props.label}
      onRetry={download.start}
      retryLabel="Retry download"
    />
  );
}
