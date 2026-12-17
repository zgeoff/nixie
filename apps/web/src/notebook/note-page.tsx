import type { ContractOutputs } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../components/page-styles.ts';
import { ReplyText } from '../components/reply-text.tsx';
import { ShownTime } from '../components/shown-time.tsx';
import { describeCallError } from '../errors/describe-call-error.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { formatNoteLink } from './format-note-link.ts';

export interface NotePageProps {
  readonly noteID: string;
}

// One note as nixie keeps it now, with its links and every version. The body is the assistant's
// own writing, shown as markdown as v1 showed it.
export function NotePage(props: NotePageProps): ReactNode {
  const nixie = useNixieClient();
  const [isForgotten, setForgotten] = useState(false);

  const note = useQuery({
    ...nixie.queryUtils.notebook.read.queryOptions({ input: { noteID: props.noteID } }),
    enabled: !isForgotten,
  });

  if (isForgotten) {
    return (
      <main className={pageStyles.page}>
        <p role="status">The note is forgotten.</p>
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
        <p role="alert">
          {note.error instanceof ORPCError && note.error.code === 'NOT_FOUND'
            ? 'No note has this ID. It may be forgotten.'
            : `The note did not load. ${describeCallError(note.error)}`}
        </p>
      ) : null}
      {note.data === undefined ? null : (
        <NoteView
          note={note.data}
          onForgotten={() => {
            setForgotten(true);
          }}
        />
      )}
    </main>
  );
}

type Note = ContractOutputs['notebook']['read'];

interface NoteViewProps {
  readonly note: Note;
  readonly onForgotten: () => void;
}

function NoteView(props: NoteViewProps): ReactNode {
  const note = props.note;
  const links = [...note.links, ...note.linkedFrom];

  return (
    <article aria-label={note.title} className={pageStyles.stack}>
      <h1 className={pageStyles.heading}>{note.title === '' ? 'Untitled note' : note.title}</h1>
      <p className={pageStyles.muted}>
        {note.state === 'retired' ? 'Retired · ' : ''}
        {note.shortID === null ? '' : `${note.shortID} · `}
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
      <NoteVersions noteID={note.noteID} />
      <NoteForgetControl note={note} onForgotten={props.onForgotten} />
    </article>
  );
}

interface NoteVersionsProps {
  readonly noteID: string;
}

function NoteVersions(props: NoteVersionsProps): ReactNode {
  const nixie = useNixieClient();

  const versions = useQuery(
    nixie.queryUtils.notebook.versions.queryOptions({ input: { noteID: props.noteID } }),
  );

  return (
    <section aria-label="History">
      <h2 className={pageStyles.subheading}>History</h2>
      {versions.isError ? (
        <p role="alert">The history did not load. {describeCallError(versions.error)}</p>
      ) : null}
      <ol className={pageStyles.list}>
        {(versions.data?.versions ?? []).toReversed().map((version) => (
          <li className={pageStyles.row} key={version.version}>
            <span className={pageStyles.muted}>
              Version {version.version} by {version.author} · <ShownTime atMs={version.atMs} />
            </span>
            {version.hidden ? (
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

interface NoteForgetControlProps {
  readonly note: Note;
  readonly onForgotten: () => void;
}

// Forgets the note at the version the owner reads, so nothing written since goes unseen.
function NoteForgetControl(props: NoteForgetControlProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();

  // the version shown when the owner opened the confirmation, which the forget names
  const [openVersion, setOpenVersion] = useState<number | null>(null);

  const forget = useMutation(
    nixie.queryUtils.notebook.forget.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: nixie.queryUtils.notebook.key() });
        props.onForgotten();
      },
      onError: (error) => {
        if (error instanceof ORPCError && error.code === 'STALE_VERSION') {
          void queryClient.invalidateQueries({ queryKey: nixie.queryUtils.notebook.key() });
        }
      },
    }),
  );

  if (openVersion === null) {
    return (
      <button
        className={pageStyles.button}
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
    <div aria-label="Forget this note" className={pageStyles.confirmation} role="group">
      <span>
        Forget this note for good at version {openVersion}? It goes with all its versions and links.
      </span>
      <button
        disabled={forget.isPending}
        onClick={() => {
          forget.mutate({ noteID: props.note.noteID, version: openVersion });
        }}
        type="button"
      >
        Forget for good
      </button>
      <button
        disabled={forget.isPending}
        onClick={() => {
          setOpenVersion(null);

          forget.reset();
        }}
        type="button"
      >
        Keep
      </button>
      {forget.isError ? (
        <p role="alert">The forget did not finish. {describeCallError(forget.error)}</p>
      ) : null}
    </div>
  );
}
