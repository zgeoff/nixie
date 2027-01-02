import type { OutputOf } from '@heynixie/contract';
import {
  Empty,
  List,
  LoadMore,
  Loading,
  SearchForm,
  SearchToolbar,
  SegmentedControl,
  TickRow,
} from '@heynixie/design-system';
import type { InfiniteData } from '@tanstack/react-query';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { useKeptMatches } from '../../system/act/use-kept-matches.ts';
import { useListSearch } from '../../system/act/use-list-search.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MailRow } from './mail-row.tsx';
import type { MailBox } from './types.ts';

const BOXES = [
  { value: 'received', label: 'Received' },
  { value: 'sent', label: 'Sent' },
] as const;

const searchDelayMs = 300;
const pageSize = 50;
const firstPage: string | null = null;

const BOX_WORDS = {
  received: { label: 'Mail that arrived', empty: 'No mail yet.' },
  sent: { label: 'Mail that the assistant wrote', empty: 'The assistant has sent no mail.' },
} as const;

// The mail of one box, newest first.
export function MailList(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [box, setBox] = useState<MailBox>('received');
  const words = BOX_WORDS[box];
  const search = useListSearch(searchDelayMs);
  const text = search.query;
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const isUnread = box === 'received' && unreadOnly;

  const filter = {
    box,
    limit: pageSize,
    ...(text === '' ? {} : { text }),
    ...(isUnread ? { isUnread: true as const } : {}),
  };

  const [didForget, setDidForget] = useState(false);

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('mail.list'), 'pages', filter],
    ...buildSearchOptions(box),
    enabled: !search.isTyping,
    queryFn: (page) =>
      runRead(nixie, 'mail.list', {
        ...filter,
        ...(page.pageParam === null ? {} : { before: page.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page: OutputOf<'mail.list'>) => page.next,
  });

  const dropForgotten = async (mailID: string): Promise<void> => {
    const queryKey = [...buildOperationKey('mail.list'), 'pages'];

    // Cancelling a pending read can restore its previous result. Remove the message from every
    // box and search after cancellation so that a failed refresh cannot show it again.
    await queryClient.cancelQueries({ queryKey });

    queryClient.setQueriesData<InfiniteData<OutputOf<'mail.list'>>>(
      { queryKey },
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            mails: page.mails.filter((mail) => mail.mailID !== mailID),
          })),
        },
    );

    await queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.list') });
  };

  const isSearching = search.isTyping || listed.isPlaceholderData;
  const matches = useKeptMatches(listed, box);

  // The list that a failed search keeps is only to read.
  const isKept = listed.data === undefined;
  const mails = (matches?.pages ?? []).flatMap((page) => page.mails);
  const isConfirming = mails.some((mail) => mail.mailID === forgetting);
  const noMail = isUnread ? 'No unread mail.' : words.empty;
  const noMatches = isUnread ? 'No matches in unread mail.' : `No matches in ${box} mail.`;

  return (
    <>
      <SearchToolbar
        isSticky
        search={
          <SearchForm
            disabled={isConfirming}
            label="Search subject and message"
            {...search.field}
          />
        }
      >
        <SegmentedControl
          isDisabled={isConfirming}
          label="Which mail to show"
          onChange={setBox}
          options={BOXES}
          value={box}
        />
        {box === 'received' ? (
          <TickRow
            isDisabled={isConfirming}
            isTicked={unreadOnly}
            label="Unread only"
            onTick={setUnreadOnly}
          />
        ) : null}
      </SearchToolbar>
      {didForget ? <AfterForgetLines /> : null}
      {listed.isPending || (isSearching && mails.length === 0) ? (
        <Loading>
          {search.field.words.trim() === '' ? 'Loading the mail…' : 'Searching mail…'}
        </Loading>
      ) : null}
      {search.isTyping || listed.isFetchNextPageError ? null : (
        <ReadProblem read={listed} showsEarlier={isKept && mails.length > 0}>
          The mail did not load.
        </ReadProblem>
      )}
      {!isSearching && listed.data !== undefined && mails.length === 0 ? (
        <Empty isSearch={text !== '' || isUnread}>{text === '' ? noMail : noMatches}</Empty>
      ) : null}
      {mails.length === 0 ? null : (
        <List aria-busy={isSearching} aria-label={words.label}>
          {mails.map((mail) => (
            <MailRow
              key={mail.mailID}
              mail={mail}
              isForgetting={mail.mailID === forgetting}
              onForgetChange={setForgetting}
              isDisabled={isConfirming || isSearching || isKept}
              onForgotten={() => {
                setDidForget(true);
                void dropForgotten(mail.mailID);
              }}
            />
          ))}
        </List>
      )}
      {!isSearching && listed.hasNextPage ? (
        <LoadMore
          failure={
            listed.isFetchNextPageError
              ? `Older mail did not load. ${describeRequestError(listed.error)}`
              : undefined
          }
          isLoading={listed.isFetching}
          label="Show older mail"
          onLoad={() => {
            void listed.fetchNextPage();
          }}
        />
      ) : null}
    </>
  );
}
