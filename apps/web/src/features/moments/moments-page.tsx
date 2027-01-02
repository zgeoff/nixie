import {
  Badge,
  Empty,
  List,
  LoadMore,
  Loading,
  Note,
  Page,
  PageHeader,
  Row,
  SearchForm,
  SearchToolbar,
  TickRow,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { useKeptMatches } from '../../system/act/use-kept-matches.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { WhoseFilter } from '../../system/owners/whose-filter.tsx';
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
    ...buildSearchOptions(),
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

  const matches = useKeptMatches(found, search.whose);
  const rows = matches?.pages.flatMap((page) => page.moments) ?? [];

  const moments =
    query === undefined ? rows.toSorted((left, right) => right.keptAtMs - left.keptAtMs) : rows;

  const hasNone = found.data !== undefined && !found.isPlaceholderData && moments.length === 0;
  const hasFilter = query !== undefined || search.whose !== undefined;
  const isWordsOnly = query !== undefined && found.data?.pages[0]?.isMeaningReady === false;

  return (
    <Page>
      <PageHeader actions={<MomentsExport />} title="Moments" />
      <MomentsSearchForm onSearch={props.onSearch} search={search} />
      {isWordsOnly ? (
        <Note>This search went by words alone, because search by meaning isn't ready yet.</Note>
      ) : null}
      {found.isPending ? <Loading>Loading the moments…</Loading> : null}
      {found.isFetchNextPageError ? null : (
        <ReadProblem read={found} showsEarlier={found.data === undefined && rows.length > 0}>
          The moments did not load.
        </ReadProblem>
      )}
      {hasNone && !hasFilter ? (
        <Empty>No moments yet. Ask nixie to keep a part of your conversation.</Empty>
      ) : null}
      {hasNone && hasFilter ? <Empty isSearch>No moment matches the search.</Empty> : null}
      <List aria-busy={found.isPlaceholderData} aria-label="Moments">
        {moments.map((moment) => (
          <MomentRow key={moment.momentID} moment={moment} search={search} />
        ))}
      </List>
      {found.hasNextPage ? (
        <LoadMore
          failure={
            found.isFetchNextPageError
              ? `Older moments did not load. ${describeRequestError(found.error)}`
              : undefined
          }
          isLoading={found.isFetchingNextPage || found.isPlaceholderData}
          label="Show older moments"
          onLoad={() => {
            void found.fetchNextPage();
          }}
        />
      ) : null}
    </Page>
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
    <SearchToolbar
      isSticky
      onClear={
        isRetired || props.search.whose !== undefined || submitted !== ''
          ? () => {
              setDraft({ submitted, text: '' });

              props.onSearch({});
            }
          : undefined
      }
      search={
        <SearchForm
          formLabel="Search moments"
          onSubmit={() => {
            submit(isRetired);
          }}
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
      }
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
      <TickRow
        label="Show retired moments"
        isTicked={isRetired}
        onTick={(checked) => {
          submit(checked);
        }}
      />
    </SearchToolbar>
  );
}

interface MomentRowProps {
  readonly moment: MomentSummary;
  readonly search: MomentsSearch;
}

const dayTile = css({
  borderColor: 'border.slip',
  borderRadius: 'panelField',
  borderWidth: 'thin',
  display: 'grid',
  justifyItems: 'center',
  minWidth: '48px',
  overflow: 'hidden',
  paddingBottom: '1',
  textStyle: 'panelTitle',
});

const monthStyles = css({
  backgroundColor: 'bg.slip',
  paddingInline: '1',
  textAlign: 'center',
  textStyle: 'noteStrong',
  width: 'full',
});

function MomentRow(props: MomentRowProps): ReactNode {
  const moment = props.moment;
  const title = moment.title ?? 'A moment that nixie cannot read';
  const reflections = moment.reflectionCount;
  const origin = useThreadOrigin({ threadID: moment.threadID, atMs: null }).origin;
  const owners = useItemOwners();

  const day = new Date(moment.keptAtMs);

  return (
    <Row
      aria-label={title}
      facts={
        <>
          Kept{' '}
          {origin === null ? null : (
            <>
              in <InlineLink to={origin.to}>{origin.label}</InlineLink>{' '}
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
          {formatOwnerParts(moment, owners).map((part) => ` · ${part}`)}
        </>
      }
      lead={
        <span aria-hidden="true" className={dayTile}>
          <span className={monthStyles}>
            {day.toLocaleDateString(undefined, { month: 'short' })}
          </span>
          {day.toLocaleDateString(undefined, { day: 'numeric' })}
        </span>
      }
      linkArea="row"
      mark={moment.state === 'retired' ? <Badge tone="plain">Retired</Badge> : null}
      title={
        <InlineLink
          params={{ momentID: moment.momentID }}
          search={props.search}
          to="/moments/$momentID"
        >
          {title}
        </InlineLink>
      }
    />
  );
}
