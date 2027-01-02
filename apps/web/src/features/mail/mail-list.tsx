import type { OutputOf } from '@heynixie/contract';
import type { InfiniteData } from '@tanstack/react-query';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { runRead } from '../../system/act/run-read.ts';
import { useListSearch } from '../../system/act/use-list-search.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchForm } from '../../system/design/search-field/search-form.tsx';
import { SearchToolbar } from '../../system/design/search-field/search-toolbar.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
    ...buildSearchOptions(box, isUnread),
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
  const mails = (listed.data?.pages ?? []).flatMap((page) => page.mails);
  const isConfirming = mails.some((mail) => mail.mailID === forgetting);
  const noMail = isUnread ? 'No unread mail.' : words.empty;
  const noMatches = isUnread ? 'No matches in unread mail.' : `No matches in ${box} mail.`;

  return (
    <>
      <fieldset
        className={css({ display: 'flex', flexDirection: 'column', gap: '3', minWidth: '0' })}
        disabled={isConfirming}
        aria-label="Filter mail"
      >
        <SearchToolbar search={<SearchForm label="Search subject and message" {...search.field} />}>
          <SegmentedControl
            label="Which mail to show"
            options={BOXES}
            value={box}
            onChange={setBox}
          />
          {box === 'received' ? (
            <label
              className={css({
                display: 'flex',
                gap: '2',
                alignItems: 'center',
                cursor: 'pointer',
                minHeight: '44px',
                textStyle: 'noteStrong',
              })}
            >
              <TickBox label="Unread only" isTicked={unreadOnly} onTick={setUnreadOnly} />
              Unread only
            </label>
          ) : null}
        </SearchToolbar>
      </fieldset>
      {didForget ? <AfterForgetLines /> : null}
      {listed.isPending || (isSearching && mails.length === 0) ? (
        <p role="status" className={pageStyles.muted}>
          {search.field.words.trim() === '' ? 'Loading the mail…' : 'Searching mail…'}
        </p>
      ) : null}
      {!isSearching && listed.isSuccess && mails.length === 0 ? (
        <p role="status" className={pageStyles.muted}>
          {text === '' ? noMail : noMatches}
        </p>
      ) : null}
      <ul aria-label={words.label} aria-busy={isSearching} className={pageStyles.list}>
        {mails.map((mail) => (
          <MailRow
            key={mail.mailID}
            mail={mail}
            isForgetting={mail.mailID === forgetting}
            onForgetChange={setForgetting}
            isDisabled={isConfirming || isSearching}
            onForgotten={() => {
              setDidForget(true);
              void dropForgotten(mail.mailID);
            }}
          />
        ))}
      </ul>
      {!search.isTyping && listed.isError ? (
        <div className={pageStyles.stack}>
          <p role="alert">
            {listed.isFetchNextPageError ? 'Older mail did not load.' : 'The mail did not load.'}{' '}
            {describeRequestError(listed.error)}
          </p>
          <div>
            <Pressable
              label="Load it again"
              kind="plain"
              size="small"
              disabled={listed.isFetching}
              onClick={() => {
                if (listed.isFetchNextPageError) {
                  void listed.fetchNextPage();
                } else {
                  void listed.refetch();
                }
              }}
              type="button"
            />
          </div>
        </div>
      ) : null}
      {!isSearching && listed.hasNextPage && !listed.isError ? (
        <div>
          <Pressable
            kind="plain"
            size="medium"
            label={listed.isFetchingNextPage ? 'Loading older mail…' : 'Show older mail'}
            disabled={listed.isFetching}
            onClick={() => {
              void listed.fetchNextPage();
            }}
            type="button"
          />
        </div>
      ) : null}
    </>
  );
}
