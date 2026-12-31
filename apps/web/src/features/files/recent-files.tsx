import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { SentFile } from './sent-file.tsx';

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

  const [page] = query.data?.pages ?? [];

  if (query.isError) {
    return (
      <Link to="/files" className={pageStyles.link}>
        Couldn’t load recent files. Open Files
      </Link>
    );
  }

  if (page === undefined || page.files.length === 0) {
    return null;
  }

  return (
    <section>
      <h3>Recent files</h3>
      {page.files.map((file) => (
        <div key={file.file}>
          <button
            type="button"
            aria-expanded={opened === file.file}
            className={css({
              display: 'block',
              maxWidth: 'full',
              paddingBlock: '2',
              truncate: true,
              cursor: 'pointer',
              _hover: { color: 'link' },
            })}
            onClick={() => {
              setOpened((current) => (current === file.file ? null : file.file));
            }}
          >
            {formatFileName(file.name)}
          </button>
          {opened === file.file ? <SentFile file={file.file} /> : null}
        </div>
      ))}
    </section>
  );
}
