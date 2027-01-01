import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { WhoseFilter } from '../../system/owners/whose-filter.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useThreadOrigin } from '../../system/subjects/use-thread-origin.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { LISTED_MOMENTS } from './constants.ts';
import { MomentsExport } from './moments-export.tsx';
import type { MomentSummary, MomentsSearch } from './types.ts';

export interface MomentsPageProps {
  readonly search: MomentsSearch;
  readonly onSearch: (search: MomentsSearch) => void;
}

const firstPage: string | null = null;

// The moments, newest first. A search gives one page, of the best matches.
export function MomentsPage(props: MomentsPageProps): ReactNode {
  const nixie = useNixieClient();
  const search = props.search;
  const query = search.query;

  const input = {
    ...(query === undefined ? {} : { query }),
    ...(search.retired === true ? { includeRetired: true } : {}),
    ...toWhoseInput(search.whose),
    limit: LISTED_MOMENTS,
  };

  const found = useInfiniteQuery({
    queryKey: [...buildOperationKey('moments.find'), input, 'pages'],
    queryFn: (context) =>
      runRead(nixie, 'moments.find', {
        ...input,
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next ?? undefined,
  });

  const rows = found.data?.pages.flatMap((page) => page.moments) ?? [];

  const moments =
    query === undefined ? rows.toSorted((left, right) => right.keptAtMs - left.keptAtMs) : rows;

  const isWordsOnly = query !== undefined && found.data?.pages[0]?.isMeaningReady === false;

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Moments</h1>
        <MomentsExport />
      </div>
      <MomentsSearchForm onSearch={props.onSearch} search={search} />
      <WhoseFilter
        onChange={(whose) => {
          const { whose: _whose, ...remaining } = search;

          props.onSearch({ ...remaining, ...(whose === undefined ? {} : { whose }) });
        }}
        whose={search.whose}
      />
      {isWordsOnly ? (
        <p className={pageStyles.muted}>
          This search went by words alone, because search by meaning isn't ready yet.
        </p>
      ) : null}
      {found.isPending ? <p className={pageStyles.muted}>Loading the moments…</p> : null}
      {found.isError ? (
        <p role="alert">
          The moments did not load. {describeRequestError(found.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void found.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {found.isSuccess && moments.length === 0 ? (
        <p className={pageStyles.muted}>
          {query === undefined
            ? 'No moments yet. Ask nixie to keep a part of your conversation.'
            : 'No moment matches the search.'}
        </p>
      ) : null}
      <ol aria-label="Moments" className={pageStyles.list}>
        {moments.map((moment) => (
          <MomentRow key={moment.momentID} moment={moment} />
        ))}
      </ol>
      {found.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={found.isFetchingNextPage}
          onClick={() => {
            void found.fetchNextPage();
          }}
          type="button"
        >
          {found.isFetchingNextPage ? 'Loading…' : 'Show older moments'}
        </button>
      ) : null}
    </main>
  );
}

function MomentsSearchForm(props: MomentsPageProps): ReactNode {
  const submitted = props.search.query ?? '';
  const [draft, setDraft] = useState({ submitted, text: submitted });

  // Browser history changes the submitted words without replacing the focused field.
  if (draft.submitted !== submitted) {
    setDraft({ submitted, text: submitted });
  }

  const text = draft.text;
  const isRetired = props.search.retired === true;

  const submit = (includesRetired: boolean, query = text.trim()): void => {
    props.onSearch({
      ...(query === '' ? {} : { query }),
      ...(includesRetired ? { retired: true } : {}),
      ...(props.search.whose === undefined ? {} : { whose: props.search.whose }),
    });
  };

  return (
    <form
      aria-label="Search moments"
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        gap: '12px',
        alignItems: 'center',
        '& > div': { flex: '1 1 18rem', minWidth: '0' },
      })}
      onSubmit={(event) => {
        event.preventDefault();

        submit(isRetired);
      }}
      role="search"
    >
      <SearchField
        label="Words"
        submitLabel="Search"
        maxLength={500}
        placeholder="Search titles, notes and reflections"
        words={text}
        onSearch={(words) => {
          setDraft({ submitted, text: words });

          if (words === '' && props.search.query !== undefined) {
            submit(isRetired, '');
          }
        }}
      />
      <label className={pageStyles.check}>
        <TickBox
          label="Show retired moments"
          isTicked={isRetired}
          onTick={(checked) => {
            submit(checked);
          }}
        />
        Show retired moments
      </label>
    </form>
  );
}

interface MomentRowProps {
  readonly moment: MomentSummary;
}

function MomentRow(props: MomentRowProps): ReactNode {
  const moment = props.moment;
  const title = moment.title ?? 'A moment that nixie cannot read';
  const reflections = moment.reflectionCount;
  const origin = useThreadOrigin({ threadID: moment.threadID, atMs: null }).origin;
  const owners = useItemOwners();

  return (
    <li aria-label={title} className={pageStyles.row}>
      <Link
        className={css({
          textStyle: 'panelTitle',
          color: 'text',
          _hover: { textDecoration: 'underline', textUnderlineOffset: '4px' },
        })}
        params={{ momentID: moment.momentID }}
        to="/moments/$momentID"
      >
        {title}
      </Link>
      <span className={pageStyles.muted}>
        Kept{' '}
        {origin === null ? null : (
          <>
            in{' '}
            <Link className={pageStyles.link} to={origin.to}>
              {origin.label}
            </Link>{' '}
          </>
        )}
        <ShownTime atMs={moment.keptAtMs} />
        {moment.editedAtMs === null ? null : (
          <>
            {' · edited '}
            <ShownTime atMs={moment.editedAtMs} />
          </>
        )}
        {reflections === 0
          ? null
          : ` · ${String(reflections)} ${reflections === 1 ? 'reflection' : 'reflections'}`}
        {moment.state === 'retired' ? ' · retired' : null}
        {formatOwnerParts(moment, owners).map((part) => ` · ${part}`)}
      </span>
    </li>
  );
}
