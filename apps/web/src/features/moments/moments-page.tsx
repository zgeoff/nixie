import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { runRead } from '../../system/act/run-read.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
import { useMomentSearch } from './use-moment-search.ts';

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
    ...buildSearchOptions(search.whose, search.retired),
    queryFn: (context) =>
      runRead(
        nixie,
        'moments.find',
        {
          ...input,
          ...(context.pageParam === null ? {} : { after: context.pageParam }),
        },
        { signal: context.signal },
      ),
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
      {isWordsOnly ? (
        <p className={pageStyles.muted}>
          This search went by words alone, because search by meaning isn't ready yet.
        </p>
      ) : null}
      {found.isPending ? <p className={pageStyles.muted}>Loading the moments…</p> : null}
      {found.isError ? (
        <p role="alert">
          The moments did not load. {describeRequestError(found.error)}{' '}
          <Pressable
            kind="plain"
            size="small"
            label="Load them again"
            onClick={() => {
              if (found.isFetchNextPageError) {
                void found.fetchNextPage();
              } else {
                void found.refetch();
              }
            }}
            type="button"
          />
        </p>
      ) : null}
      {found.isSuccess && !found.isPlaceholderData && moments.length === 0 ? (
        <p className={pageStyles.muted}>
          {query === undefined && search.whose === undefined
            ? 'No moments yet. Ask nixie to keep a part of your conversation.'
            : 'No moment matches the search.'}
        </p>
      ) : null}
      <ol aria-busy={found.isPlaceholderData} aria-label="Moments" className={pageStyles.list}>
        {moments.map((moment) => (
          <MomentRow key={moment.momentID} moment={moment} search={search} />
        ))}
      </ol>
      {found.hasNextPage ? (
        <div className={pageStyles.actions}>
          <Pressable
            label={found.isFetchingNextPage ? 'Loading…' : 'Show older moments'}
            kind="plain"
            size="medium"
            disabled={found.isFetchingNextPage || found.isPlaceholderData}
            onClick={() => {
              void found.fetchNextPage();
            }}
            type="button"
          />
        </div>
      ) : null}
    </main>
  );
}

function MomentsSearchForm(props: MomentsPageProps): ReactNode {
  const submitted = props.search.query ?? '';
  const [draft, setDraft] = useState({ submitted, text: submitted });

  // Browser history changes the submitted words without replacing the focused field.
  if (draft.submitted !== submitted) {
    const words = draft.text.trim() === submitted ? draft.text : submitted;

    setDraft({ submitted, text: words });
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

  useMomentSearch(text, submitted, (words) => {
    submit(isRetired, words);
  });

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
        enterKeyHint="search"
        submitLabel="Search"
        maxLength={500}
        placeholder="Search titles, notes and reflections"
        words={text}
        onSearch={(words) => {
          setDraft({ submitted, text: words });

          if (words.trim() === '' && props.search.query !== undefined) {
            submit(isRetired, '');
          }
        }}
      />
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          columnGap: '5',
          rowGap: '2',
          '& select': { minWidth: '0', maxWidth: 'full', textOverflow: 'ellipsis' },
          '& label': { minHeight: '44px', minWidth: '0', maxWidth: 'full' },
        })}
      >
        <WhoseFilter
          onChange={(whose) => {
            const query = text.trim();

            props.onSearch({
              ...(query === '' ? {} : { query }),
              ...(isRetired ? { retired: true } : {}),
              ...(whose === undefined ? {} : { whose }),
            });
          }}
          whose={props.search.whose}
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
        {isRetired || props.search.whose !== undefined || submitted !== '' ? (
          <Pressable
            kind="plain"
            size="small"
            label="Clear filters"
            icon="close"
            onClick={() => {
              setDraft({ submitted, text: '' });

              props.onSearch({});
            }}
          />
        ) : null}
      </div>
    </form>
  );
}

interface MomentRowProps {
  readonly moment: MomentSummary;
  readonly search: MomentsSearch;
}

function MomentRow(props: MomentRowProps): ReactNode {
  const moment = props.moment;
  const title = moment.title ?? 'A moment that nixie cannot read';
  const reflections = moment.reflectionCount;
  const origin = useThreadOrigin({ threadID: moment.threadID, atMs: null }).origin;
  const owners = useItemOwners();

  const day = new Date(moment.keptAtMs);

  return (
    <li
      aria-label={title}
      className={css({
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0,1fr)',
        gap: '4',
        alignItems: 'start',
        paddingBlock: '4',
        borderBottomWidth: '1px',
        borderColor: 'border.hairline',
      })}
    >
      <span
        aria-hidden="true"
        className={css({
          display: 'grid',
          minWidth: '48px',
          justifyItems: 'center',
          borderRadius: 'panelField',
          borderWidth: 'thin',
          borderColor: 'border.slip',
          boxShadow: '3px 3px 0 {colors.bg.slip}',
          overflow: 'hidden',
          paddingBottom: '1',
          '&[data-retired]': { opacity: 0.65 },
        })}
        data-retired={moment.state === 'retired' || undefined}
      >
        <span
          className={css({
            backgroundColor: 'bright.sky',
            color: 'text.onBright',
            textStyle: 'noteStrong',
            width: 'full',
            textAlign: 'center',
            paddingInline: '1',
          })}
        >
          {day.toLocaleDateString(undefined, { month: 'short' })}
        </span>
        <strong className={css({ textStyle: 'panelTitle' })}>
          {day.toLocaleDateString(undefined, { day: 'numeric' })}
        </strong>
      </span>
      <div className={css({ display: 'grid', gap: '1', minWidth: '0', overflowWrap: 'anywhere' })}>
        <Link
          className={css({
            textStyle: 'panelTitle',
            _phone: { textStyle: 'menuPlace' },
            color: 'text',
            _hover: { textDecoration: 'underline', textUnderlineOffset: '4px' },
          })}
          params={{ momentID: moment.momentID }}
          search={props.search}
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
      </div>
    </li>
  );
}
