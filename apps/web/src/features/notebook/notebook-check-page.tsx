import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { OWN_NOTES_LABEL } from './constants.ts';
import { formatLinkReason } from './format-link-reason.ts';
import { formatRecordKind } from './format-record-kind.ts';
import type { LinkedRecord } from './types.ts';

export interface NotebookCheckPageProps {
  readonly linkedRecords: readonly LinkedRecord[];
}

// The links whose record was forgotten, each with the note it starts from.
export function NotebookCheckPage(props: NotebookCheckPageProps): ReactNode {
  const nixie = useNixieClient();
  const broken = useQuery(buildOperationQuery(nixie, 'notebook.list-broken-links', {}));
  const links = broken.data?.links ?? [];
  const total = broken.data?.total ?? 0;

  return (
    <main className={pageStyles.page}>
      <BackLink to="/notebook" label="Notebook" />
      <h1 className={pageStyles.heading}>Broken links</h1>
      {total > 0 ? (
        <p className={pageStyles.muted}>
          Open a note to see where it linked to a record that’s gone.
        </p>
      ) : null}
      {broken.isPending ? <p className={pageStyles.muted}>Loading the links…</p> : null}
      {broken.isError ? (
        <p role="alert">
          The links did not load. {describeRequestError(broken.error)}{' '}
          <Pressable
            label="Check again"
            kind="plain"
            size="small"
            onClick={() => {
              void broken.refetch();
            }}
          />
        </p>
      ) : null}
      {broken.isSuccess && total === 0 ? (
        <p role="status" className={pageStyles.muted}>
          No link is broken.
        </p>
      ) : null}
      {total > links.length ? (
        <p className={pageStyles.muted}>
          These are {links.length} of {total} broken links.
        </p>
      ) : null}
      <ul aria-label="Broken links" className={pageStyles.list}>
        {links.map((link) => (
          <li
            className={pageStyles.row}
            key={[link.fromNoteID, link.item, link.type, link.to.type, link.to.id].join('/')}
          >
            <Link
              className={css({
                textStyle: 'panelTitle',
                _phone: { textStyle: 'menuPlace' },
                color: 'link',
                display: 'flex',
                alignItems: 'center',
                minHeight: '44px',
                _hover: { textDecoration: 'underline' },
              })}
              params={{ noteID: link.fromNoteID }}
              to="/notebook/$noteID"
            >
              {link.title}
            </Link>
            <span className={pageStyles.muted}>
              {[
                link.isPrivate ? OWN_NOTES_LABEL : null,
                link.item === null ? null : `Item ${String(link.item)}`,
                `links to ${formatRecordKind(link.to.type, props.linkedRecords)} that is gone`,
                formatLinkReason(link),
              ]
                .filter((part) => part !== null)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
