import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NOTE_SUBJECT_TYPE } from './constants.ts';
import { formatRecordKind } from './format-record-kind.ts';
import type { NoteSearch, ReadNote } from './types.ts';

export interface NoteLinksProps {
  readonly note: ReadNote;

  // the switch for private notes, which each linked note's page takes over
  readonly search: NoteSearch;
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
const list = css({ listStyleType: 'disc', paddingInlineStart: '5' });

export function NoteLinks(props: NoteLinksProps): ReactNode {
  const links = props.note.links ?? [];
  const linkedFrom = props.note.linkedFrom ?? [];

  return (
    <>
      <section aria-label="Links" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>Links</h2>
        {links.length === 0 ? (
          <p className={pageStyles.muted}>This note links to nothing.</p>
        ) : null}
        {order.map((type) => {
          const ofType = links.filter((link) => link.type === type);

          return ofType.length === 0 ? null : (
            <div key={type}>
              <h3>{labels[type]}</h3>
              <ul aria-label={labels[type]} className={list}>
                {ofType.map((link) => (
                  <li key={`${link.to.type}/${link.to.id}/${String(link.item)}`}>
                    {link.item === null ? null : `Item ${String(link.item)} · `}
                    <LinkTarget link={link} search={props.search} />
                    <LinkReason link={link} />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
      <section aria-label="Linked from" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>Linked from</h2>
        {linkedFrom.length === 0 ? (
          <p className={pageStyles.muted}>No note links here.</p>
        ) : (
          <ul className={list}>
            {linkedFrom.map((link) => (
              <li key={`${link.fromNoteID}/${link.type}/${String(link.item)}`}>
                <Link
                  className={pageStyles.link}
                  params={{ noteID: link.fromNoteID }}
                  search={props.search}
                  to="/notebook/$noteID"
                >
                  {link.title ?? "A note that can't be read"}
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
  readonly search: NoteSearch;
}

function LinkTarget(props: LinkTargetProps): ReactNode {
  const link = props.link;
  const kind = formatRecordKind(link.to.type);

  if (link.isGone) {
    return <span className={pageStyles.muted}>Gone ({kind})</span>;
  }

  if (link.to.type === NOTE_SUBJECT_TYPE) {
    return (
      <Link
        className={pageStyles.link}
        params={{ noteID: link.to.id }}
        search={props.search}
        to="/notebook/$noteID"
      >
        {link.title ?? "A note that can't be read"}
      </Link>
    );
  }

  if (link.to.type === 'memory.item') {
    return (
      <Link className={pageStyles.link} to="/memory">
        {link.title ?? kind}
      </Link>
    );
  }

  return link.title ?? kind;
}

interface LinkReasonProps {
  readonly link: Pick<NoteLink, 'reason' | 'isReasonDamaged' | 'isReasonHidden'>;
}

function LinkReason(props: LinkReasonProps): ReactNode {
  if (props.link.isReasonDamaged === true) {
    return <span className={pageStyles.muted}> — its reason can't be read</span>;
  }

  if (props.link.isReasonHidden === true) {
    return <span className={pageStyles.muted}> — turn on “Show private” to read its reason</span>;
  }

  return props.link.reason === null ? null : (
    <span className={pageStyles.muted}> — {props.link.reason}</span>
  );
}
