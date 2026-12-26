import type { InputOf } from '@heynixie/contract';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { readNoteRefusal } from './read-note-refusal.ts';
import type { NoteSearch } from './types.ts';

export interface NoteHistoryProps {
  readonly noteID: string;
  readonly shownVersion: number;
  readonly search: NoteSearch;
}

const newest: number | null = null;

export function NoteHistory(props: NoteHistoryProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const actors = useActors();
  const isPrivateShown = props.search.private === true;

  const input: InputOf<'notebook.versions'> = {
    noteID: props.noteID,
    ...(isPrivateShown ? { showPrivate: true } : {}),
  };

  const versions = useInfiniteQuery({
    queryKey: [...buildOperationKey('notebook.versions'), input],
    queryFn: (context) => {
      const after = context.pageParam === null ? {} : { after: context.pageParam };

      return runRead(nixie, 'notebook.versions', { ...input, ...after });
    },
    initialPageParam: newest,
    getNextPageParam: (last) => (last.kind === 'versions' ? last.next : null),
    ...(isPrivateShown ? { gcTime: 0 } : {}),
  });

  const loadOlder = async (): Promise<void> => {
    const loaded = await versions.fetchNextPage();

    // the note was forgotten elsewhere, so its words leave the page before it reads the note again
    if (readNoteRefusal(loaded.error) === 'not-found') {
      await queryClient.resetQueries({
        queryKey: [...buildOperationKey('notebook.read'), { noteID: props.noteID }],
      });
    }
  };

  const listed = (versions.data?.pages ?? []).flatMap((page) =>
    page.kind === 'versions' ? page.versions : [],
  );

  return (
    <section aria-label="History">
      <h2 className={pageStyles.subheading}>History</h2>
      {versions.isError ? (
        <p role="alert">The history did not load. {describeRequestError(versions.error)}</p>
      ) : null}
      <ol className={pageStyles.list}>
        {listed.map((version) => (
          <li className={pageStyles.row} key={version.version}>
            <Link
              aria-current={version.version === props.shownVersion ? 'true' : undefined}
              className={pageStyles.link}
              params={{ noteID: props.noteID }}
              search={{ ...props.search, version: version.version }}
              to="/notebook/$noteID"
            >
              Version {version.version}
            </Link>
            <span className={pageStyles.muted}>
              <ShownTime atMs={version.atMs} />
              {[
                formatActor(version.actorID, actors.youID, actors.labels),
                version.writer === null ? null : `from ${version.writer}`,
                version.model,
                version.characters === null
                  ? null
                  : `${String(version.characters)} ${version.characters === 1 ? 'character' : 'characters'}`,
              ]
                .filter((part) => part !== null)
                .map((part) => ` · ${part}`)
                .join('')}
            </span>
          </li>
        ))}
      </ol>
      {versions.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={versions.isFetchingNextPage}
          onClick={() => {
            void loadOlder();
          }}
          type="button"
        >
          {versions.isFetchingNextPage ? 'Loading…' : 'Load older versions'}
        </button>
      ) : null}
    </section>
  );
}
