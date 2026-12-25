import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatNoteLink } from './format-note-link.ts';
import { NoteForgetConfirmation } from './note-forget-confirmation.tsx';

export interface NotePageProps {
  readonly noteID: string;
}

// One note as nixie keeps it now, with its links and every version. The body is the assistant's own
// writing, shown as markdown.
export function NotePage(props: NotePageProps): ReactNode {
  const nixie = useNixieClient();
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);
  const isForgotten = forgotten !== null;

  const note = useQuery({
    ...buildOperationQuery(nixie, 'notebook.read', { noteID: props.noteID }),
    enabled: !isForgotten,
  });

  const found = note.data?.kind === 'found' ? note.data.note : null;

  if (isForgotten || found?.state === 'forgotten') {
    return (
      <main className={pageStyles.page}>
        <p role="status">
          The note is forgotten.
          {forgotten?.mayLeaveQuotes === true ? ` ${DAMAGED_MAY_LEAVE_QUOTES_TEXT}` : null}
        </p>
        {isForgotten ? <AfterForgetLines /> : null}
        <Link className={pageStyles.link} to="/notebook">
          Back to the notebook
        </Link>
      </main>
    );
  }

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} to="/notebook">
        Notebook
      </Link>
      {note.isPending ? <p className={pageStyles.muted}>Loading the note…</p> : null}
      {note.isError ? (
        <p role="alert">The note did not load. {describeRequestError(note.error)}</p>
      ) : null}
      {note.data?.kind === 'not-found' ? (
        <p role="alert">No note has this ID. It may be forgotten.</p>
      ) : null}
      {found === null ? null : (
        <NoteView
          note={found}
          onForgotten={(mayLeaveQuotes) => {
            setForgotten({ mayLeaveQuotes });
          }}
        />
      )}
    </main>
  );
}

type FoundNote = Extract<OutputOf<'notebook.read'>, { kind: 'found' }>['note'];

type Note = Extract<FoundNote, { state: 'active' | 'retired' }>;

interface NoteViewProps {
  readonly note: Note;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

function NoteView(props: NoteViewProps): ReactNode {
  const note = props.note;
  const links = [...note.links, ...note.linkedFrom];

  return (
    <article aria-label={note.title} className={pageStyles.stack}>
      <h1 className={pageStyles.heading}>{note.title === '' ? 'Untitled note' : note.title}</h1>
      <p className={pageStyles.muted}>
        {note.state === 'retired' ? 'Retired · ' : ''}
        {`${note.shortID} · `}
        version {note.version} · edited <ShownTime atMs={note.editedAtMs} />
      </p>
      {note.tags.length === 0 ? null : (
        <p className={pageStyles.muted}>Tags: {note.tags.join(', ')}</p>
      )}
      <ReplyText text={note.body} />
      {links.length === 0 ? null : (
        <section aria-label="Links">
          <h2 className={pageStyles.subheading}>Links</h2>
          <ul className={pageStyles.list}>
            {links.map((link) => {
              const shown = formatNoteLink(link, note.noteID);

              return (
                <li key={link.linkID}>
                  {shown.noteID === null ? (
                    shown.text
                  ) : (
                    <Link
                      className={pageStyles.link}
                      params={{ noteID: shown.noteID }}
                      to="/notebook/$noteID"
                    >
                      {shown.text}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <NoteForgetControl note={note} onForgotten={props.onForgotten} />
      <NoteVersions noteID={note.noteID} />
    </article>
  );
}

interface NoteForgetControlProps {
  readonly note: Note;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

function NoteForgetControl(props: NoteForgetControlProps): ReactNode {
  // the version shown when the owner opened the confirmation, which the forget names
  const [openVersion, setOpenVersion] = useState<number | null>(null);
  const isCatchingUp = useCatchingUp('notebook.read');

  if (openVersion === null) {
    return (
      <button
        className={pageStyles.button}
        disabled={isCatchingUp}
        onClick={() => {
          setOpenVersion(props.note.version);
        }}
        type="button"
      >
        Forget this note
      </button>
    );
  }

  return (
    <NoteForgetConfirmation
      noteID={props.note.noteID}
      onClosed={() => {
        setOpenVersion(null);
      }}
      onForgotten={props.onForgotten}
      version={openVersion}
    />
  );
}

interface NoteVersionsProps {
  readonly noteID: string;
}

function NoteVersions(props: NoteVersionsProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();

  const versions = useQuery(
    buildOperationQuery(nixie, 'notebook.versions', { noteID: props.noteID }),
  );

  const listed = versions.data?.kind === 'found' ? versions.data.versions : [];

  return (
    <section aria-label="History">
      <h2 className={pageStyles.subheading}>History</h2>
      {versions.isError ? (
        <p role="alert">The history did not load. {describeRequestError(versions.error)}</p>
      ) : null}
      <ol className={pageStyles.list}>
        {listed.toReversed().map((version) => (
          <li className={pageStyles.row} key={version.version}>
            <span className={pageStyles.muted}>
              Version {version.version} by{' '}
              {formatActor(version.actorID, actors.youID, actors.labels)} ·{' '}
              <ShownTime atMs={version.atMs} />
            </span>
            {!('title' in version) || version.isPrivate ? (
              <span className={pageStyles.muted}>Written while private, so no words show.</span>
            ) : (
              <span>
                {version.title ?? 'Title unchanged'}
                {version.body === null ? null : (
                  <span className={pageStyles.muted}> · {version.body.length} characters</span>
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
