import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { css, cx } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { focusRingStyles } from '../../system/design/focus-ring/focus-ring-styles.ts';
import { ListRow } from '../../system/design/list-row/list-row.tsx';
import { formatFileSize } from '../../system/files/format-file-size.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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

  const files = query.isSuccess ? (query.data.pages[0]?.files ?? []) : [];

  return (
    <section aria-label="Recent files">
      <div>
        <h3>Recent files</h3>
        <Link className={pageStyles.sectionLink} to="/files">
          All files
        </Link>
      </div>
      {query.isPending ? <p className={pageStyles.muted}>Loading files…</p> : null}
      {query.isError ? <p className={pageStyles.muted}>Couldn’t load recent files.</p> : null}
      {query.isSuccess && files.length === 0 ? (
        <p className={pageStyles.muted}>No files yet.</p>
      ) : null}
      {files.map((file) =>
        isInlineImage(file.mediaType) ? (
          <div key={file.file}>
            <button
              type="button"
              aria-expanded={opened === file.file}
              aria-label={formatFileName(file.name)}
              className={cx(
                focusRingStyles,
                css({
                  display: 'block',
                  width: 'full',
                  '& > span::after': {
                    content: '""',
                    width: '7px',
                    height: '7px',
                    marginRight: '2',
                    borderBottomWidth: '1.5px',
                    borderRightWidth: '1.5px',
                    transform: 'rotate(45deg)',
                    flexShrink: 0,
                  },
                  '&[aria-expanded=true] > span::after': { transform: 'rotate(225deg)' },
                }),
              )}
              onClick={() => {
                setOpened((current) => (current === file.file ? null : file.file));
              }}
            >
              <ListRow label={formatFileName(file.name)} detail={formatFileSize(file.bytes)} />
            </button>
            {opened === file.file ? (
              <div
                ref={handleOpenFile}
                className={css({
                  scrollMarginBlock: '2',
                  backgroundColor: 'surface',
                  borderRadius: 'panelField',
                  padding: '2',
                  marginBottom: '2',
                  '& button > img': { maxHeight: '25dvh' },
                })}
              >
                <SentFile file={file.file} />
              </div>
            ) : null}
          </div>
        ) : (
          <RecentDownload
            key={file.file}
            file={{ id: file.file, name: formatFileName(file.name) }}
            bytes={file.bytes}
          />
        ),
      )}
    </section>
  );
}

// The file details can arrive after the row opens at the bottom of the window.
function handleOpenFile(node: HTMLDivElement | null): (() => void) | undefined {
  if (node === null) {
    return undefined;
  }

  const observer = new ResizeObserver(() => {
    if (node.previousElementSibling === node.ownerDocument.activeElement) {
      node.scrollIntoView({ block: 'nearest' });
    }
  });

  node.scrollIntoView({ block: 'nearest' });
  observer.observe(node);

  return () => {
    observer.disconnect();
  };
}

interface RecentDownloadProps {
  readonly file: NamedFile;
  readonly bytes: number;
}

function RecentDownload(props: RecentDownloadProps): ReactNode {
  const download = useFileDownload(props.file);

  return (
    <div>
      <button
        type="button"
        aria-label={`Download ${props.file.name}`}
        className={cx(focusRingStyles, css({ display: 'block', width: 'full' }))}
        aria-busy={download.isPending}
        disabled={download.isPending}
        onClick={download.start}
      >
        <ListRow label={props.file.name} detail={formatFileSize(props.bytes)} icon="download" />
      </button>
      {download.failure === null ? null : (
        <FileFailure failure={download.failure} sentence="The download did not finish." />
      )}
    </div>
  );
}
