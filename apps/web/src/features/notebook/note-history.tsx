import type { InputOf } from '@heynixie/contract';
import { LoadMore, Loading, VersionList, VersionRow } from '@heynixie/design-system';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runRead } from '../../system/act/run-read.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { NotebookSearch } from './types.ts';

export interface NoteHistoryProps {
  readonly noteID: string;
  readonly shownVersion: number;
  readonly filters: NotebookSearch;
}

const newest: number | null = null;

export function NoteHistory(props: NoteHistoryProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const actors = useActors();
  const input: InputOf<'notebook.versions'> = { noteID: props.noteID };

  const versions = useInfiniteQuery({
    queryKey: [...buildOperationKey('notebook.versions'), input],
    queryFn: (context) => {
      const after = context.pageParam === null ? {} : { after: context.pageParam };

      return runRead(nixie, 'notebook.versions', { ...input, ...after });
    },
    initialPageParam: newest,
    getNextPageParam: (last) => last.next,
  });

  const loadHistory = async (older: boolean): Promise<void> => {
    const loaded = await (older ? versions.fetchNextPage() : versions.refetch());

    // the note was forgotten elsewhere, so its words leave the page before it reads the note again
    if (readRefusalKind(loaded.error) === 'not-found') {
      await queryClient.resetQueries({
        queryKey: [...buildOperationKey('notebook.read'), { noteID: props.noteID }],
      });
    }
  };

  const listed = (versions.data?.pages ?? []).flatMap((page) => page.versions);

  return (
    <>
      {versions.isPending ? <Loading>Loading history…</Loading> : null}
      <ReadProblem
        read={{
          error: versions.error,
          isError: versions.isError && !versions.isFetchNextPageError,
          isFetching: versions.isFetching,
          refetch: () => loadHistory(false),
        }}
      >
        The history did not load.
      </ReadProblem>
      <VersionList>
        {listed.map((version) => (
          <VersionRow
            key={version.version}
            selected={version.version === props.shownVersion}
            when={<ShownTime atMs={version.atMs} />}
            title={
              <Link
                aria-current={version.version === props.shownVersion ? 'true' : undefined}
                params={{ noteID: props.noteID }}
                search={{ ...props.filters, version: version.version }}
                to="/notebook/$noteID"
              >
                Version {version.version}
              </Link>
            }
          >
            <span>
              {[
                formatActor(version.actorID, actors.youID, actors.labels),
                version.writer === null ? null : `from ${version.writer}`,
                version.model,
                version.characters === null
                  ? null
                  : `${String(version.characters)} ${version.characters === 1 ? 'character' : 'characters'}`,
              ]
                .filter((part) => part !== null)
                .join(' · ')}
            </span>
          </VersionRow>
        ))}
      </VersionList>
      {versions.hasNextPage ? (
        <LoadMore
          failure={
            versions.isFetchNextPageError
              ? `The older versions did not load. ${describeRequestError(versions.error)}`
              : undefined
          }
          isLoading={versions.isFetching}
          label="Load older versions"
          onLoad={() => {
            void loadHistory(true);
          }}
        />
      ) : null}
    </>
  );
}
