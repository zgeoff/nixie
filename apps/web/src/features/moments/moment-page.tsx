import {
  Empty,
  LoadMore,
  Loading,
  Page,
  PageHeader,
  Pressable,
  ReadFailure,
  Section,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useThreadOrigin } from '../../system/subjects/use-thread-origin.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MomentEdges } from './moment-edges.tsx';
import { MomentEntries } from './moment-entries.tsx';
import { MomentForgetControl } from './moment-forget-control.tsx';
import { MomentLinks } from './moment-links.tsx';
import { MomentNote } from './moment-note.tsx';
import { MomentReflections } from './moment-reflections.tsx';
import { MomentRename } from './moment-rename.tsx';
import { MomentSystemSwitch } from './moment-system-switch.tsx';
import type { LinkedMemory, MomentPartProps } from './types.ts';

export interface MomentPageProps {
  readonly momentID: string;
  readonly memory: LinkedMemory | null;
}

const firstPage: string | null = null;

const about = css({
  backgroundColor: 'bg.card',
  borderColor: 'border.hairline',
  borderRadius: 'panel',
  borderWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  minWidth: '0',
  padding: '4',
  lg: {
    position: 'sticky',
    top: '3',
    maxHeight: 'calc(100dvh - {sizes.appBar} - 3rem)',
    overflowY: 'auto',
  },
});

const columns = css({
  alignItems: 'start',
  display: 'grid',
  gap: '6',
  gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'minmax(0,2fr) minmax(17rem,1fr)' },
});

// One moment: its title, your note, what models made of it, and the conversation in its own words.
export function MomentPage(props: MomentPageProps): ReactNode {
  const nixie = useNixieClient();
  const momentID = props.momentID;
  const details = useRef<HTMLElement>(null);
  const [forgotten, setForgotten] = useState<true | null>(null);

  const read = useInfiniteQuery({
    queryKey: [...buildOperationKey('moments.read'), { momentID, include: 'all' }, 'pages'],
    queryFn: (context) =>
      runRead(nixie, 'moments.read', {
        momentID,
        include: 'all',
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next ?? undefined,
    enabled: forgotten === null,
  });

  if (forgotten !== null) {
    return (
      <Page>
        <BackLink search to="/moments" label="Back to the moments" />
        <p role="status">The moment is forgotten.</p>
        <AfterForgetLines />
      </Page>
    );
  }

  // A read that fails keeps the last one, with any words you are writing. It would still show a moment
  // forgotten elsewhere.
  const refusal = readRefusalKind(read.error);
  const pages = refusal === 'not-found' ? [] : (read.data?.pages ?? []);
  const moment = pages.at(0);

  const forget = (
    <MomentForgetControl
      version={moment?.version ?? 1}
      momentID={momentID}
      onForgotten={() => {
        setForgotten(true);
      }}
    />
  );

  const back = <BackLink search to="/moments" label="Moments" />;

  if (moment === undefined) {
    return (
      <Page width="split">
        {back}
        {read.isPending ? <Loading>Loading the moment…</Loading> : null}
        {match(refusal)
          .with(null, () => <ReadProblem read={read}>The moment did not load.</ReadProblem>)
          .with('not-found', () => (
            <div role="alert">
              <Empty>No moment has this ID. It may be forgotten.</Empty>
            </div>
          ))
          .otherwise(() => (
            <ReadFailure reason={describeRequestError(read.error)}>
              The moment did not load.
            </ReadFailure>
          ))}
        {refusal === 'damaged' ? forget : null}
      </Page>
    );
  }

  return (
    <Page width="split">
      <PageHeader
        actions={
          <>
            <MomentRename moment={moment} />
            <div className={css({ lg: { display: 'none' } })}>
              <Pressable
                label="Notes & links"
                kind="plain"
                size="small"
                onClick={() => {
                  details.current?.focus();
                  details.current?.scrollIntoView({ block: 'start' });
                }}
              />
            </div>
            {forget}
          </>
        }
        back={back}
        facts={<MomentFacts moment={moment} />}
        title={moment.title}
      />
      {read.isFetchNextPageError ? null : (
        <ReadProblem read={read}>The moment did not load.</ReadProblem>
      )}
      <div className={columns}>
        <Section
          actions={
            <>
              <MomentOrigin moment={moment} />
              <MomentEdges moment={moment} />
            </>
          }
          title="Conversation"
        >
          <MomentEntries
            entries={pages.flatMap((page) => page.entries)}
            threadID={moment.threadID}
          />
          {read.hasNextPage ? (
            <LoadMore
              failure={
                read.isFetchNextPageError
                  ? `The rest of the conversation did not load. ${describeRequestError(read.error)}`
                  : undefined
              }
              isLoading={read.isFetchingNextPage}
              label="Show more"
              onLoad={() => {
                void read.fetchNextPage();
              }}
            />
          ) : null}
        </Section>
        <aside ref={details} tabIndex={-1} aria-label="About this moment" className={about}>
          <MomentNote moment={moment} read={read.isFetchNextPageError ? undefined : read} />
          <MomentLinks memory={props.memory} moment={moment} />
          <MomentReflections
            moment={moment}
            reflections={pages.flatMap((page) => page.reflections)}
          />
          <MomentSystemSwitch moment={moment} />
        </aside>
      </div>
    </Page>
  );
}

function MomentFacts(props: MomentPartProps): ReactNode {
  const moment = props.moment;
  const owners = useItemOwners();

  return (
    <>
      {moment.isTitleYours ? null : <p>Title by nixie</p>}
      <p>
        Kept by nixie <ShownTime atMs={moment.keptAtMs} />
        {moment.editedAtMs === null ? null : (
          <>
            {' · edited '}
            <ShownTime atMs={moment.editedAtMs} />
          </>
        )}
        {moment.state === 'retired' ? ' · retired' : null}
        {formatOwnerParts(moment, owners).map((part) => ` · ${part}`)}
      </p>
    </>
  );
}

function MomentOrigin(props: MomentPartProps): ReactNode {
  const origin = useThreadOrigin({ threadID: props.moment.threadID, atMs: null }).origin;

  return origin === null ? null : (
    <PressLink
      kind="plain"
      label={origin.to === '/' ? 'View in Yap' : `View in Yap · ${origin.label}`}
      size="small"
      to={origin.to}
    />
  );
}
