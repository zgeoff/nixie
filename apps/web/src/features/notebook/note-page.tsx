import type { InputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { NoteForgetControl } from './note-forget-control.tsx';
import { NoteHistory } from './note-history.tsx';
import { NoteLinks } from './note-links.tsx';
import type { OpenedNote } from './note-private-text.tsx';
import { NotePrivateText } from './note-private-text.tsx';
import { NoteText } from './note-text.tsx';
import { readNoteRefusal } from './read-note-refusal.ts';
import type { LinkedRecord, NoteSearch, ReadNote } from './types.ts';

export interface NotePageProps {
  readonly noteID: string;
  readonly linkedRecords: readonly LinkedRecord[];
  readonly search: NoteSearch;
  readonly onShowPrivate: () => void;
}

// One note, which you can read and forget. With "Show private" off, a private note says only that it
// is one.
export function NotePage(props: NotePageProps): ReactNode {
  const nixie = useNixieClient();
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);
  const search = props.search;
  const isPrivateShown = search.private === true;

  const input: InputOf<'notebook.read'> = {
    noteID: props.noteID,
    part: 'all',
    ...(search.version === undefined ? {} : { version: search.version }),
    ...(isPrivateShown ? { showPrivate: true } : {}),
  };

  const read = useQuery({
    ...buildOperationQuery(nixie, 'notebook.read', input),
    enabled: forgotten === null,

    // what a private note says leaves the browser with the page, or with the switch
    ...(isPrivateShown ? { gcTime: 0 } : {}),
  });

  const back = (
    <Link
      className={pageStyles.link}
      search={isPrivateShown ? { private: true } : {}}
      to="/notebook"
    >
      Notebook
    </Link>
  );

  if (forgotten !== null) {
    return (
      <main className={pageStyles.page}>
        {back}
        <p role="status">
          The note is forgotten.
          {forgotten.mayLeaveQuotes ? ` ${DAMAGED_MAY_LEAVE_QUOTES_TEXT}` : null}
        </p>
        <AfterForgetLines />
      </main>
    );
  }

  const refusal = readNoteRefusal(read.error);

  // A failed read keeps what the page read before, and a note forgotten elsewhere must leave.
  const found = refusal === null ? read.data : undefined;

  const forget = (
    <NoteForgetControl
      noteID={props.noteID}
      note={found?.kind === 'note' ? found : null}
      onForgotten={(mayLeaveQuotes) => {
        setForgotten({ mayLeaveQuotes });
      }}
    />
  );

  return (
    <main className={pageStyles.page}>
      {back}
      {read.isPending ? <p className={pageStyles.muted}>Loading the note…</p> : null}
      {refusal === 'not-found' ? (
        <p role="alert">No note has this ID. It may be forgotten.</p>
      ) : null}
      {refusal === 'no-version' ? <p role="alert">The note has no such version.</p> : null}
      {read.isError && refusal === null ? (
        <p role="alert">The note did not load. {describeRequestError(read.error)}</p>
      ) : null}
      {found === undefined
        ? null
        : match(found)
            .with({ kind: 'private' }, () => (
              <>
                <h1 className={pageStyles.heading}>This note is private</h1>
                <button className={pageStyles.button} onClick={props.onShowPrivate} type="button">
                  Show private
                </button>
                {forget}
              </>
            ))
            .with({ kind: 'note' }, (note) => (
              <NoteView
                forget={forget}
                linkedRecords={props.linkedRecords}
                note={note}
                search={search}
              />
            ))
            .exhaustive()}
    </main>
  );
}

interface NoteViewProps {
  readonly note: ReadNote;
  readonly linkedRecords: readonly LinkedRecord[];

  // comes before the history, which loads later and grows
  readonly forget: ReactNode;
  readonly search: NoteSearch;
}

function NoteView(props: NoteViewProps): ReactNode {
  const note = props.note;
  const search = props.search.private === true ? { private: true as const } : {};

  // an opened note closes again when a new version replaces the one you opened
  const [opened, setOpened] = useState<{
    readonly version: number;
    readonly value: OpenedNote;
  } | null>(null);

  const openedHere = opened?.version === note.version ? opened.value : null;

  return (
    <article aria-label={note.title} className={pageStyles.stack}>
      <h1 className={pageStyles.heading}>{note.title}</h1>
      <p className={pageStyles.muted}>
        {[
          `Version ${String(note.version)} of ${String(note.newestVersion)}`,
          note.isPrivate ? 'Private' : null,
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
        {note.privateOpenedAtMs === null ? null : (
          <>
            {' '}
            You last opened it <ShownTime atMs={note.privateOpenedAtMs} />.
          </>
        )}
      </p>
      {note.isPrivate ? (
        <NotePrivateText
          key={note.version}
          note={note}
          onOpened={(value) => {
            setOpened({ version: note.version, value });
          }}
          opened={openedHere}
        />
      ) : (
        <NoteText key={note.version} note={note} text={note.body ?? ''} />
      )}
      <NoteLinks linkedRecords={props.linkedRecords} note={note} search={search} />
      {props.forget}
      {note.isPrivate && openedHere === null ? null : (
        <NoteHistory noteID={note.noteID} search={search} shownVersion={note.version} />
      )}
    </article>
  );
}
