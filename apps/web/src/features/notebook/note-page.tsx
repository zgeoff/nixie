import type { InputOf } from '@heynixie/contract';
import {
  Empty,
  Loading,
  Notice,
  Page,
  PageHeader,
  SlippedCard,
  Stack,
  VersionLabel,
  VersionLayout,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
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

// the name of the page while it shows no note
const NO_TITLE = 'Note';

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
      <Page>
        <PageHeader back={back} title={NO_TITLE} />
        <p role="status">The note is forgotten.</p>
        <AfterForgetLines />
      </Page>
    );
  }

  const found = checking || read.isError ? null : (read.data ?? null);

  if (found !== null) {
    return (
      <Page width="split">
        <NoteView
          checkAccess={checkAccess}
          autoCompare={checkedVersion !== found.version && found.isPrivate}
          back={back}
          filters={filters}
          requested={requested}
          linkedRecords={props.linkedRecords}
          note={found}
          onForgotten={() => {
            setForgotten(true);
          }}
        />
      </Page>
    );
  }

  const isGone = read.data === null;
  const hasNoVersion = readRefusalKind(read.error) === 'no-version';

  return (
    <Page width="split">
      <PageHeader
        actions={
          requested === undefined || isGone ? null : (
            <PressLink
              kind="plain"
              label="Latest version"
              params={{ noteID: props.noteID }}
              search={filters}
              size="small"
              to="/notebook/$noteID"
            />
          )
        }
        back={back}
        title={NO_TITLE}
      />
      {checking || read.isPending ? <Loading>Loading the note…</Loading> : null}
      {isGone || hasNoVersion ? (
        <div role="alert">
          <Empty>
            {isGone ? 'No note has this ID. It may be forgotten.' : 'The note has no such version.'}
          </Empty>
        </div>
      ) : (
        <ReadProblem read={read}>The note did not load.</ReadProblem>
      )}
    </Page>
  );
}

interface NoteViewProps {
  readonly checkAccess: (version: number) => Promise<void>;
  readonly autoCompare: boolean;
  readonly note: ReadNote;
  readonly linkedRecords: readonly LinkedRecord[];

  readonly filters: NotebookSearch;
  readonly requested: number | undefined;
  readonly back: ReactNode;
  readonly onForgotten: () => void;
}

function NoteView(props: NoteViewProps): ReactNode {
  const note = props.note;
  const owners = useItemOwners();
  const first = note.newestVersion - note.versionCount + 1;

  const link = (label: 'Older' | 'Newer' | 'Latest version', version?: number) => (
    <Link
      to="/notebook/$noteID"
      params={{ noteID: note.noteID }}
      search={{ ...props.filters, ...(version === undefined ? {} : { version }) }}
      aria-label={label}
      title={label}
    >
      <VersionLabel label={label} />
    </Link>
  );

  return (
    <article aria-label={note.title}>
      <Stack>
        <PageHeader
          actions={
            <NoteForgetControl note={note} noteID={note.noteID} onForgotten={props.onForgotten} />
          }
          back={props.back}
          facts={
            <Stack gap="tight">
              <p>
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
              <p>
                {note.readAtMs === null ? (
                  'nixie has not read it.'
                ) : (
                  <>
                    nixie last read it <ShownTime atMs={note.readAtMs} />.
                  </>
                )}
              </p>
            </Stack>
          }
          title={note.title}
        />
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
            <div className={css({ padding: { base: '4', md: '6' } })}>
              <Stack>
                <NoteText
                  key={note.version}
                  note={note}
                  autoCompare={props.autoCompare}
                  checkAccess={props.checkAccess}
                />
              </Stack>
            </div>
          </SlippedCard>
          {note.version < note.newestVersion ? (
            <Notice tone="plain">You’re seeing the current links in both directions.</Notice>
          ) : null}
          <NoteLinks linkedRecords={props.linkedRecords} note={note} />
          <NoteSystemSwitch note={note} />
        </VersionLayout>
      </Stack>
    </article>
  );
}
