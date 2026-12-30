import type { InputOf } from '@heynixie/contract';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { OWN_NOTES_LABEL } from './constants.ts';
import { NoteForgetControl } from './note-forget-control.tsx';
import { NoteHistory } from './note-history.tsx';
import { NoteLinks } from './note-links.tsx';
import { NoteSystemSwitch } from './note-system-switch.tsx';
import { NoteText } from './note-text.tsx';
import type { LinkedRecord, NoteSearch, ReadNote } from './types.ts';

export interface NotePageProps {
  readonly noteID: string;
  readonly linkedRecords: readonly LinkedRecord[];
  readonly search: NoteSearch;
}

// One note, which you can read and forget.
export function NotePage(props: NotePageProps): ReactNode {
  const [forgotten, setForgotten] = useState<true | null>(null);
  const search = props.search;

  const input: InputOf<'notebook.read'> = {
    noteID: props.noteID,
    part: 'all',
    ...(search.version === undefined ? {} : { version: search.version }),
  };

  const read = useVisitRead({
    operation: 'notebook.read',
    input,
    isEnabled: forgotten === null,
  });

  const back = (
    <Link className={pageStyles.link} to="/notebook">
      Notebook
    </Link>
  );

  if (forgotten !== null) {
    return (
      <main className={pageStyles.page}>
        {back}
        <p role="status">The note is forgotten.</p>
        <AfterForgetLines />
      </main>
    );
  }

  const found = read.isError ? null : (read.data ?? null);
  const isGone = read.data === null;
  const hasNoVersion = readRefusalKind(read.error) === 'no-version';

  const forget = (
    <NoteForgetControl
      noteID={props.noteID}
      note={found}
      onForgotten={() => {
        setForgotten(true);
      }}
    />
  );

  return (
    <main className={pageStyles.page}>
      {back}
      {read.isPending ? <p className={pageStyles.muted}>Loading the note…</p> : null}
      {isGone ? <p role="alert">No note has this ID. It may be forgotten.</p> : null}
      {hasNoVersion ? <p role="alert">The note has no such version.</p> : null}
      {read.isError && !isGone && !hasNoVersion ? (
        <p role="alert">The note did not load. {describeRequestError(read.error)}</p>
      ) : null}
      {found === null ? null : (
        <NoteView forget={forget} linkedRecords={props.linkedRecords} note={found} />
      )}
    </main>
  );
}

interface NoteViewProps {
  readonly note: ReadNote;
  readonly linkedRecords: readonly LinkedRecord[];

  // comes before the history, which loads later and grows
  readonly forget: ReactNode;
}

function NoteView(props: NoteViewProps): ReactNode {
  const note = props.note;
  const owners = useItemOwners();

  return (
    <article aria-label={note.title} className={pageStyles.stack}>
      <h1 className={pageStyles.heading}>{note.title}</h1>
      <p className={pageStyles.muted}>
        {[
          `Version ${String(note.version)} of ${String(note.newestVersion)}`,
          ...formatOwnerParts(note, owners),
          note.isPrivate ? OWN_NOTES_LABEL : null,
          note.isRetired ? 'Retired' : null,
          note.shortID,
        ]
          .filter((part) => part !== null)
          .join(' · ')}
        {' · edited '}
        <ShownTime atMs={note.versionAtMs} />
      </p>
      {note.tags.length === 0 ? null : (
        <p className={pageStyles.muted}>Tags: {note.tags.join(', ')}</p>
      )}
      <p className={pageStyles.muted}>
        {note.readAtMs === null ? (
          'nixie has not read it.'
        ) : (
          <>
            nixie last read it <ShownTime atMs={note.readAtMs} />.
          </>
        )}
      </p>
      <NoteSystemSwitch note={note} />
      <NoteText key={note.version} note={note} />
      <NoteLinks linkedRecords={props.linkedRecords} note={note} />
      {props.forget}
      <NoteHistory noteID={note.noteID} shownVersion={note.version} />
    </article>
  );
}
