import {
  Empty,
  List,
  ListHeading,
  Loading,
  Pressable,
  Row,
  RowToggle,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { formatFileSize } from '../../system/files/format-file-size.ts';
import { PressLink } from '../../system/links/press-link.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileFailure } from './file-failure.tsx';
import { isInlineImage } from './is-inline-image.ts';
import { SentFile } from './sent-file.tsx';
import type { NamedFile } from './types.ts';
import { useFileDownload } from './use-file-download.ts';

const firstPage: number | null = null;

export function RecentFiles(): ReactNode {
  const [opened, setOpened] = useState<string | null>(null);
  const nixie = useNixieClient();

  // Keep this page under the archive key so an erase removes a file before the next read.
  const query = useInfiniteQuery({
    queryKey: [...buildOperationKey('files.list'), 'pages', 'recent'],
    queryFn: (context) => runRead(nixie, 'files.list', { limit: 3 }, { signal: context.signal }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next,
  });

  const files = query.data?.pages[0]?.files;

  return (
    <section aria-label="Recent files">
      <Stack gap="tight">
        <ListHeading
          actions={<PressLink arrow kind="plain" label="All files" size="small" to="/files" />}
          level={3}
          size="group"
          title="Recent files"
        />
        {query.isPending ? <Loading>Loading files…</Loading> : null}
        <ReadProblem read={query}>The recent files did not load.</ReadProblem>
        {files?.length === 0 ? <Empty>No files yet.</Empty> : null}
        <List aria-label="Recent files" density="compact">
          {files?.map((file) => {
            const named = { id: file.file, name: formatFileName(file.name) };
            const isOpen = opened === file.file;
            const nextOpened = isOpen ? null : file.file;

            return isInlineImage(file.mediaType) ? (
              <RecentPicture
                bytes={file.bytes}
                file={named}
                isOpen={isOpen}
                key={file.file}
                onToggle={() => {
                  setOpened(nextOpened);
                }}
              />
            ) : (
              <RecentDownload bytes={file.bytes} file={named} key={file.file} />
            );
          })}
        </List>
      </Stack>
    </section>
  );
}

interface RecentFileProps {
  readonly file: NamedFile;
  readonly bytes: number;
}

interface RecentPictureProps extends RecentFileProps {
  readonly isOpen: boolean;
  readonly onToggle: () => void;
}

// The window is small, so the picture leaves room for the rows.
const openPicture = css({ scrollMarginBlock: '2', '& button > img': { maxHeight: '25dvh' } });

function RecentPicture(props: RecentPictureProps): ReactNode {
  return (
    <Row
      facts={formatFileSize(props.bytes)}
      title={
        <RowToggle isOpen={props.isOpen} onToggle={props.onToggle}>
          {props.file.name}
        </RowToggle>
      }
    >
      {props.isOpen ? (
        <div className={openPicture} ref={handleOpenFile}>
          <SentFile file={props.file.id} />
        </div>
      ) : null}
    </Row>
  );
}

// The file details can arrive after the row opens at the bottom of the window.
function handleOpenFile(node: HTMLDivElement | null): (() => void) | undefined {
  if (node === null) {
    return undefined;
  }

  const observer = new ResizeObserver(() => {
    if (node.closest('li')?.contains(node.ownerDocument.activeElement) === true) {
      node.scrollIntoView({ block: 'nearest' });
    }
  });

  node.scrollIntoView({ block: 'nearest' });
  observer.observe(node);

  return () => {
    observer.disconnect();
  };
}

function RecentDownload(props: RecentFileProps): ReactNode {
  const download = useFileDownload(props.file);

  return (
    <Row
      end={
        <Pressable
          aria-busy={download.isPending}
          aria-label={`Download ${props.file.name}`}
          disabled={download.isPending}
          icon="download"
          kind="plain"
          onClick={download.start}
          shape="round"
          size="small"
        />
      }
      facts={formatFileSize(props.bytes)}
      title={props.file.name}
    >
      {download.failure === null ? null : (
        <FileFailure failure={download.failure} sentence="The download did not finish." />
      )}
    </Row>
  );
}
