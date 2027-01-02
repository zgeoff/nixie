import type { InputOf } from '@heynixie/contract';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { VersionLayout } from '../../system/design/version-layout/version-layout.tsx';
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
import { NoteTags } from './note-tags.tsx';
import { NoteText } from './note-text.tsx';
import type { LinkedRecord, NoteSearch, NotebookSearch, ReadNote } from './types.ts';

export interface NotePageProps {
  readonly noteID: string;
  readonly linkedRecords: readonly LinkedRecord[];
  readonly search: NoteSearch;
}

// One note, which you can read and forget.
export function NotePage(props: NotePageProps): ReactNode {
  const [checking, setChecking] = useState(false);
  const [checkedVersion, setCheckedVersion] = useState<number | null>(null);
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

  const refetch = read.refetch;

  const checkAccess = useCallback(
    async (version: number) => {
      setCheckedVersion(version);
      setChecking(true);

      try {
        await refetch();
      } finally {
        setChecking(false);
      }
    },
    [refetch],
  );

  const { version: requested, ...filters } = search;
  const back = <BackLink to="/notebook" search={filters} label="Notebook" />;

  if (forgotten !== null) {
    return (
      <main className={pageStyles.page}>
        {back}
        <p role="status">The note is forgotten.</p>
        <AfterForgetLines />
      </main>
    );
  }

  const found = checking || read.isError ? null : (read.data ?? null);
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
    <main className={cx(pageStyles.page, css({ lg: { maxWidth: '76rem' } }))}>
      <div className={pageStyles.rowHeader}>
        {back}
        {requested === undefined || isGone || found !== null ? null : (
          <Link
            to="/notebook/$noteID"
            params={{ noteID: props.noteID }}
            search={filters}
            className={pageStyles.sectionLink}
          >
            Latest version
          </Link>
        )}
      </div>
      {checking || read.isPending ? <p className={pageStyles.muted}>Loading the note…</p> : null}
      {isGone ? <p role="alert">No note has this ID. It may be forgotten.</p> : null}
      {hasNoVersion ? <p role="alert">The note has no such version.</p> : null}
      {read.isError && !isGone && !hasNoVersion ? (
        <p role="alert">
          The note did not load. {describeRequestError(read.error)}{' '}
          <Pressable
            label="Try again"
            size="small"
            kind="plain"
            onClick={() => {
              void read.refetch();
            }}
          />
        </p>
      ) : null}
      {found === null ? null : (
        <NoteView
          checkAccess={checkAccess}
          autoCompare={checkedVersion !== found.version && found.isPrivate}
          filters={filters}
          requested={requested}
          forget={forget}
          linkedRecords={props.linkedRecords}
          note={found}
        />
      )}
    </main>
  );
}

interface NoteViewProps {
  readonly checkAccess: (version: number) => Promise<void>;
  readonly autoCompare: boolean;
  readonly note: ReadNote;
  readonly linkedRecords: readonly LinkedRecord[];

  readonly filters: NotebookSearch;
  readonly requested: number | undefined;
  readonly forget: ReactNode;
}

function NoteView(props: NoteViewProps): ReactNode {
  const note = props.note;
  const owners = useItemOwners();
  const first = note.newestVersion - note.versionCount + 1;

  const link = (label: string, version?: number) => (
    <Link
      to="/notebook/$noteID"
      params={{ noteID: note.noteID }}
      search={{ ...props.filters, ...(version === undefined ? {} : { version }) }}
    >
      {label}
    </Link>
  );

  return (
    <article aria-label={note.title} className={pageStyles.stack}>
      <header className={css({ display: 'grid', gap: '1', gridTemplateColumns: 'minmax(0,1fr)' })}>
        <div className={pageStyles.rowHeader}>
          <h1 className={pageStyles.heading}>{note.title}</h1>
          {props.forget}
        </div>
        <p className={pageStyles.muted}>
          {[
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
        <NoteTags tags={note.tags} />
        <p className={pageStyles.muted}>
          {note.readAtMs === null ? (
            'nixie has not read it.'
          ) : (
            <>
              nixie last read it <ShownTime atMs={note.readAtMs} />.
            </>
          )}
        </p>
      </header>
      <VersionLayout
        version={note.version}
        latest={note.newestVersion}
        older={note.version > first ? link('Older', note.version - 1) : null}
        newer={note.version < note.newestVersion ? link('Newer', note.version + 1) : null}
        current={props.requested === undefined ? null : link('Latest version')}
        history={
          <NoteHistory noteID={note.noteID} shownVersion={note.version} filters={props.filters} />
        }
      >
        <SlippedCard variant="panel">
          <div
            className={css({
              display: 'flex',
              flexDirection: 'column',
              gap: '4',
              minWidth: '0',
              padding: { base: '4', md: '6' },
              '& > *': { minWidth: '0' },
            })}
          >
            <NoteText
              key={note.version}
              note={note}
              autoCompare={props.autoCompare}
              checkAccess={props.checkAccess}
            />
          </div>
        </SlippedCard>
        {note.version < note.newestVersion ? (
          <p className={pageStyles.muted}>You’re seeing the current links in both directions.</p>
        ) : null}
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'repeat(2,minmax(0,1fr))' },
            gap: '5',
            paddingTop: '3',
          })}
        >
          <NoteLinks linkedRecords={props.linkedRecords} note={note} />
        </div>
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: '3',
            paddingBlock: '3',
            borderBlockWidth: '1px',
            borderColor: 'border.hairline',
            '& label': { minHeight: '44px', cursor: 'pointer' },
          })}
        >
          <div>
            <NoteSystemSwitch note={note} />
            <span className={pageStyles.muted}>Every agent can see a system note.</span>
            {note.version < note.newestVersion ? (
              <p className={pageStyles.muted}>
                System applies to every version, including the latest one.
              </p>
            ) : null}
          </div>
        </div>
      </VersionLayout>
    </article>
  );
}
