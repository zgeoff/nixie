import { Badge, Empty, List, Loading, Page, PageHeader, Row } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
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
    <Page>
      <PageHeader
        back={<BackLink label="Notebook" to="/notebook" />}
        facts={total > links.length ? `These are ${links.length} of ${total} broken links.` : null}
        title="Broken links"
      />
      {broken.isPending ? <Loading>Loading the links…</Loading> : null}
      <ReadProblem read={broken}>The links did not load.</ReadProblem>
      {broken.data?.total === 0 ? <Empty isSearch>No link is broken.</Empty> : null}
      <List aria-label="Broken links">
        {links.map((link) => (
          <Row
            facts={[
              link.item === null ? null : `Item ${String(link.item)}`,
              `links to ${formatRecordKind(link.to.type, props.linkedRecords)} that is gone`,
              formatLinkReason(link),
            ]
              .filter((part) => part !== null)
              .join(' · ')}
            key={[link.fromNoteID, link.item, link.type, link.to.type, link.to.id].join('/')}
            linkArea="row"
            mark={link.isPrivate ? <Badge tone="plain">{OWN_NOTES_LABEL}</Badge> : null}
            title={
              <Link params={{ noteID: link.fromNoteID }} to="/notebook/$noteID">
                {link.title}
              </Link>
            }
          />
        ))}
      </List>
    </Page>
  );
}
