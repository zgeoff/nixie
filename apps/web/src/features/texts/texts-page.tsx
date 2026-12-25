import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ConnectForm } from './connect-form.tsx';
import { ConnectedNumber } from './connected-number.tsx';
import { TextRow } from './text-row.tsx';

const pageSize = 50;
const firstPage: string | null = null;

// The assistant's own phone number, and the texts that arrived at it.
export function TextsPage(): ReactNode {
  const nixie = useNixieClient();
  const [mayLeaveQuotes, setMayLeaveQuotes] = useState(false);

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('texts.list'), 'pages'],
    queryFn: (page) =>
      runRead(nixie, 'texts.list', {
        limit: pageSize,
        ...(page.pageParam === null ? {} : { before: page.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page: OutputOf<'texts.list'>) => page.next,
  });

  const pages = listed.data?.pages ?? [];
  const texts = pages.flatMap((page) => page.texts);
  const [newest] = pages;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Texts</h1>
      <p className={pageStyles.muted}>
        The assistant sends and reads texts with a phone number of its own. A text to a number you
        don't know asks you first.
      </p>
      {newest === undefined ? null : <NumberPart number={newest.number} />}
      {mayLeaveQuotes ? <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p> : null}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the texts…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The texts did not load. {describeCallError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && texts.length === 0 ? (
        <p className={pageStyles.muted}>No texts yet.</p>
      ) : null}
      <ul aria-label="Texts that arrived" className={pageStyles.list}>
        {texts.map((text) => (
          <TextRow key={text.textID} onForgotten={setMayLeaveQuotes} text={text} />
        ))}
      </ul>
      {listed.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={listed.isFetchingNextPage}
          onClick={() => {
            void listed.fetchNextPage();
          }}
          type="button"
        >
          Show older texts
        </button>
      ) : null}
    </main>
  );
}

interface NumberPartProps {
  readonly number: string | null;
}

function NumberPart(props: NumberPartProps): ReactNode {
  return props.number === null ? <ConnectForm /> : <ConnectedNumber number={props.number} />;
}
