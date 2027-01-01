import type { InputOf } from '@heynixie/contract';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runRead } from '../../system/act/run-read.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface NoteHistoryProps {
  readonly noteID: string;
  readonly shownVersion: number;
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
    <section aria-label="History" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>History</h2>
      {versions.isPending ? <p role="status">Loading history…</p> : null}
      {versions.isError ? (
        <p role="alert">
          The history did not load. {describeRequestError(versions.error)}{' '}
          <Pressable
            label="Retry history"
            kind="plain"
            size="small"
            onClick={() => {
              void loadHistory(versions.isFetchNextPageError);
            }}
          />
        </p>
      ) : null}
      <ol className={pageStyles.list}>
        {listed.map((version) => (
          <li className={pageStyles.row} key={version.version}>
            <div className={pageStyles.rowHeader}>
              <Link
                aria-current={version.version === props.shownVersion ? 'true' : undefined}
                className={css({
                  display: 'inline-flex',
                  alignItems: 'center',
                  minHeight: '44px',
                  width: 'fit-content',
                  textStyle: 'menuPlace',
                  color: 'link',
                  _hover: { textDecoration: 'underline' },
                })}
                params={{ noteID: props.noteID }}
                search={{ version: version.version }}
                to="/notebook/$noteID"
              >
                Version {version.version}
              </Link>
              {version.version === props.shownVersion ? (
                <strong className={css({ textStyle: 'noteStrong' })}>Reading now</strong>
              ) : null}
            </div>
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
      {versions.hasNextPage && !versions.isFetchNextPageError ? (
        <Pressable
          label={versions.isFetchingNextPage ? 'Loading…' : 'Load older versions'}
          kind="plain"
          size="medium"
          disabled={versions.isFetchingNextPage}
          onClick={() => {
            void loadHistory(true);
          }}
        />
      ) : null}
    </section>
  );
}
