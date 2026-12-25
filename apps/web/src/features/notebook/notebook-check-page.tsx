import type { InputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatLinkReason } from './format-link-reason.ts';
import { formatRecordKind } from './format-record-kind.ts';
import type { LinkedRecord } from './types.ts';

export interface NotebookCheckPageProps {
  readonly linkedRecords: readonly LinkedRecord[];
  readonly isPrivateShown: boolean;
  readonly onShowPrivateChange: (isPrivateShown: boolean) => void;
}

// The links whose record was forgotten, each with the note it starts from.
export function NotebookCheckPage(props: NotebookCheckPageProps): ReactNode {
  const nixie = useNixieClient();
  const isPrivateShown = props.isPrivateShown;
  const search = isPrivateShown ? { private: true as const } : {};
  const input: InputOf<'notebook.list-broken-links'> = isPrivateShown ? { showPrivate: true } : {};

  const broken = useQuery({
    ...buildOperationQuery(nixie, 'notebook.list-broken-links', input),
    ...(isPrivateShown ? { gcTime: 0 } : {}),
  });

  const links = broken.data?.links ?? [];
  const total = broken.data?.total ?? 0;

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} search={search} to="/notebook">
        Notebook
      </Link>
      <h1 className={pageStyles.heading}>Broken links</h1>
      <label className={pageStyles.check}>
        <input
          checked={isPrivateShown}
          onChange={(event) => {
            props.onShowPrivateChange(event.target.checked);
          }}
          type="checkbox"
        />
        Show private
      </label>
      {broken.isPending ? <p className={pageStyles.muted}>Loading the links…</p> : null}
      {broken.isError ? (
        <p role="alert">The links did not load. {describeRequestError(broken.error)}</p>
      ) : null}
      {broken.isSuccess && total === 0 ? (
        <p className={pageStyles.muted}>No link is broken.</p>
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
              className={pageStyles.link}
              params={{ noteID: link.fromNoteID }}
              search={search}
              to="/notebook/$noteID"
            >
              {link.title}
            </Link>
            <span className={pageStyles.muted}>
              {[
                link.isPrivate ? 'Private' : null,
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
