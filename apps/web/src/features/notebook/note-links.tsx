import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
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

const list = css({
  listStyleType: 'none',
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  '& > li': {
    paddingBlock: '2',
    borderBottomWidth: '1px',
    borderColor: 'border.hairline',
    lineHeight: '1.65',
  },
  '& a': {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: '44px',
    maxWidth: 'full',
    textStyle: 'noteStrong',
  },
});

// A link that can't be opened has no ID, so its place in the list tells it apart.
export function NoteLinks(props: NoteLinksProps): ReactNode {
  const links = props.note.links ?? [];
  const linkedFrom = props.note.linkedFrom ?? [];

  return (
    <>
      <section aria-label="Links" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>
          Links <span className={pageStyles.muted}>{links.length}</span>
        </h2>
        {links.length === 0 ? (
          <p className={pageStyles.muted}>This note links to nothing.</p>
        ) : null}
        {order.map((type) => {
          const ofType = links.filter((link) => link.type === type);

          return ofType.length === 0 ? null : (
            <div key={type}>
              <h3 className={css({ textStyle: 'menuGroup' })}>{labels[type]}</h3>
              <ul aria-label={labels[type]} className={list}>
                {ofType.map((link, index) => (
                  <li
                    key={`${link.to.type}/${'id' in link.to ? link.to.id : index}/${String(link.item)}`}
                  >
                    {link.item === null ? null : `Item ${String(link.item)} · `}
                    <LinkTarget link={link} linkedRecords={props.linkedRecords} />
                    <LinkReason link={link} />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
      <section aria-label="Linked from" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>
          Linked from <span className={pageStyles.muted}>{linkedFrom.length}</span>
        </h2>
        {linkedFrom.length === 0 ? (
          <p className={pageStyles.muted}>No note links here.</p>
        ) : (
          <ul className={list}>
            {linkedFrom.map((link) => (
              <li key={`${link.fromNoteID}/${link.type}/${String(link.item)}`}>
                <Link
                  className={pageStyles.link}
                  params={{ noteID: link.fromNoteID }}
                  to="/notebook/$noteID"
                >
                  {link.title ?? UNTITLED_NOTE_NAME}
                </Link>
                <span className={pageStyles.muted}>
                  {` · ${labels[link.type]} this`}
                  {link.item === null ? null : ` · from item ${String(link.item)}`}
                </span>
                <LinkReason link={link} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

interface LinkTargetProps {
  readonly link: NoteLink;
  readonly linkedRecords: readonly LinkedRecord[];
}

function LinkTarget(props: LinkTargetProps): ReactNode {
  const link = props.link;
  const kind = formatRecordKind(link.to.type, props.linkedRecords);

  if (link.isGone) {
    return <span className={pageStyles.muted}>Gone ({kind})</span>;
  }

  if (!('id' in link.to)) {
    return <span className={pageStyles.muted}>Can't be opened ({kind})</span>;
  }

  const targetID = link.to.id;

  if (link.to.type === NOTE_SUBJECT_TYPE) {
    return (
      <Link className={pageStyles.link} params={{ noteID: targetID }} to="/notebook/$noteID">
        {link.title ?? UNTITLED_NOTE_NAME}
      </Link>
    );
  }

  const record = props.linkedRecords.find((linked) => linked.type === link.to.type);

  return record?.to === undefined ? (
    (link.title ?? kind)
  ) : (
    <Link className={pageStyles.link} search={record.buildSearch?.(targetID) ?? {}} to={record.to}>
      {link.title ?? kind}
    </Link>
  );
}

interface LinkReasonProps {
  readonly link: Pick<NoteLink, 'reason' | 'isReasonDamaged'>;
}

function LinkReason(props: LinkReasonProps): ReactNode {
  const words = formatLinkReason(props.link);

  return words === null ? null : <span className={pageStyles.muted}> — {words}</span>;
}
