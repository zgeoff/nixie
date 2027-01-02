import { Empty, List, ListHeading, Row, Section } from '@heynixie/design-system';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { NOTE_SUBJECT_TYPE } from './constants.ts';
import { formatLinkReason } from './format-link-reason.ts';
import { formatRecordKind } from './format-record-kind.ts';
import type { LinkedRecord, ReadNote } from './types.ts';

export interface NoteLinksProps {
  readonly note: ReadNote;
  readonly linkedRecords: readonly LinkedRecord[];
}

type NoteLink = NonNullable<ReadNote['links']>[number];

type LinkType = NoteLink['type'];

const labels = {
  supersedes: 'Supersedes',
  disputes: 'Disputes',
  'part-of': 'Part of',
  cites: 'Cites',
  related: 'Related to',
} as const satisfies Record<LinkType, string>;

const order = ['supersedes', 'disputes', 'part-of', 'cites', 'related'] as const;
const UNTITLED_NOTE_NAME = 'A note';

// A link that can't be opened has no ID, so its place in the list tells it apart.
export function NoteLinks(props: NoteLinksProps): ReactNode {
  const links = props.note.links ?? [];
  const linkedFrom = props.note.linkedFrom ?? [];

  return (
    <>
      <Section detail={links.length} title="Links">
        {links.length === 0 ? <Empty>This note links to nothing.</Empty> : null}
        {order.map((type) => {
          const ofType = links.filter((link) => link.type === type);

          return ofType.length === 0 ? null : (
            <div key={type}>
              <ListHeading level={3} size="label" title={labels[type]} />
              <List aria-label={labels[type]} density="compact">
                {ofType.map((link, index) => (
                  <Row
                    facts={formatFacts(formatItem('Item', link), formatLinkReason(link))}
                    key={`${link.to.type}/${'id' in link.to ? link.to.id : index}/${String(link.item)}`}
                    linkArea="row"
                    title={<LinkTarget link={link} linkedRecords={props.linkedRecords} />}
                  />
                ))}
              </List>
            </div>
          );
        })}
      </Section>
      <Section detail={linkedFrom.length} title="Linked from">
        {linkedFrom.length === 0 ? <Empty>No note links here.</Empty> : null}
        <List aria-label="Linked from" density="compact">
          {linkedFrom.map((link) => (
            <Row
              facts={formatFacts(
                `${labels[link.type]} this`,
                formatItem('from item', link),
                formatLinkReason(link),
              )}
              key={`${link.fromNoteID}/${link.type}/${String(link.item)}`}
              linkArea="row"
              title={
                <Link params={{ noteID: link.fromNoteID }} to="/notebook/$noteID">
                  {link.title ?? UNTITLED_NOTE_NAME}
                </Link>
              }
            />
          ))}
        </List>
      </Section>
    </>
  );
}

function formatFacts(...facts: readonly (string | null)[]): string {
  return facts.filter((fact) => fact !== null).join(' · ');
}

function formatItem(lead: string, link: Pick<NoteLink, 'item'>): string | null {
  return link.item === null ? null : `${lead} ${String(link.item)}`;
}

interface LinkTargetProps {
  readonly link: NoteLink;
  readonly linkedRecords: readonly LinkedRecord[];
}

function LinkTarget(props: LinkTargetProps): ReactNode {
  const link = props.link;
  const kind = formatRecordKind(link.to.type, props.linkedRecords);

  if (link.isGone) {
    return `Gone (${kind})`;
  }

  if (!('id' in link.to)) {
    return `Can't be opened (${kind})`;
  }

  const targetID = link.to.id;

  if (link.to.type === NOTE_SUBJECT_TYPE) {
    return (
      <Link params={{ noteID: targetID }} to="/notebook/$noteID">
        {link.title ?? UNTITLED_NOTE_NAME}
      </Link>
    );
  }

  const record = props.linkedRecords.find((linked) => linked.type === link.to.type);

  return record?.to === undefined ? (
    (link.title ?? kind)
  ) : (
    <Link search={record.buildSearch?.(targetID) ?? {}} to={record.to}>
      {link.title ?? kind}
    </Link>
  );
}
