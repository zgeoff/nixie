import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MailRow } from './mail-row.tsx';
import type { MailBox } from './types.ts';

export interface MailListProps {
  readonly box: MailBox;
}

const pageSize = 50;
const firstPage: string | null = null;

const BOX_WORDS = {
  received: { label: 'Mail that arrived', empty: 'No mail yet.' },
  sent: { label: 'Mail that the assistant wrote', empty: 'The assistant has sent no mail.' },
} as const;

// The mail of one box, newest first.
export function MailList(props: MailListProps): ReactNode {
  const nixie = useNixieClient();
  const words = BOX_WORDS[props.box];
  const [didForget, setDidForget] = useState(false);

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('mail.list'), 'pages', props.box],
    queryFn: (page) =>
      runRead(nixie, 'mail.list', {
        box: props.box,
        limit: pageSize,
        ...(page.pageParam === null ? {} : { before: page.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page: OutputOf<'mail.list'>) => page.next,
  });

  const mails = (listed.data?.pages ?? []).flatMap((page) => page.mails);

  return (
    <>
      {didForget ? <AfterForgetLines /> : null}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the mail…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The mail did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && mails.length === 0 ? (
        <p className={pageStyles.muted}>{words.empty}</p>
      ) : null}
      <ul aria-label={words.label} className={pageStyles.list}>
        {mails.map((mail) => (
          <MailRow
            key={mail.mailID}
            mail={mail}
            onForgotten={() => {
              setDidForget(true);
            }}
          />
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
          Show older mail
        </button>
      ) : null}
    </>
  );
}
