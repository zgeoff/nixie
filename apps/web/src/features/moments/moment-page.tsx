import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runRead } from '../../system/act/run-read.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useThreadOrigin } from '../../system/subjects/use-thread-origin.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MomentEdges } from './moment-edges.tsx';
import { MomentEntries } from './moment-entries.tsx';
import { MomentForgetControl } from './moment-forget-control.tsx';
import { MomentLinks } from './moment-links.tsx';
import { MomentNote } from './moment-note.tsx';
import { MomentReflections } from './moment-reflections.tsx';
import { MomentSystemSwitch } from './moment-system-switch.tsx';
import { MomentTitle } from './moment-title.tsx';
import type { LinkedMemory, MomentPartProps } from './types.ts';

export interface MomentPageProps {
  readonly momentID: string;
  readonly memory: LinkedMemory | null;
}

const firstPage: string | null = null;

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
      <main className={pageStyles.page}>
        <p role="status">The moment is forgotten.</p>
        <AfterForgetLines />
        <BackLink search to="/moments" label="Back to the moments" />
      </main>
    );
  }

  // a read that fails keeps the last one, which would still show a moment forgotten elsewhere
  const refusal = readRefusalKind(read.error);
  const pages = refusal === null ? (read.data?.pages ?? []) : [];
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

  return (
    <main className={cx(pageStyles.page, css({ lg: { maxWidth: '76rem' } }))}>
      <div className={pageStyles.rowHeader}>
        <BackLink search to="/moments" label="Moments" />
        {moment === undefined ? null : forget}
      </div>
      {read.isPending ? <p className={pageStyles.muted}>Loading the moment…</p> : null}
      {read.isError ? (
        <div className={pageStyles.actions} role="alert">
          <p>The moment did not load. {describeRequestError(read.error)}</p>
          {refusal === null ? (
            <Pressable
              kind="plain"
              size="small"
              label="Try again"
              onClick={() => {
                if (read.isFetchNextPageError) {
                  void read.fetchNextPage();
                } else {
                  void read.refetch();
                }
              }}
            />
          ) : null}
        </div>
      ) : null}
      {refusal === 'damaged' ? forget : null}
      {moment === undefined ? null : (
        <article aria-label={moment.title} className={pageStyles.stack}>
          <MomentTitle moment={moment} />
          <MomentDates moment={moment} />

          <div
            className={css({
              display: 'grid',
              gap: '6',
              alignItems: 'start',
              gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'minmax(0,2fr) minmax(17rem,1fr)' },
              '& > *': { minWidth: '0' },
            })}
          >
            <section aria-label="The conversation" className={pageStyles.stack}>
              <div className={pageStyles.rowHeader}>
                <h2 className={pageStyles.subheading}>The conversation</h2>
                <div className={pageStyles.actions}>
                  <MomentOrigin moment={moment} />
                  <MomentEdges moment={moment} />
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
                </div>
              </div>
              <MomentEntries
                entries={pages.flatMap((page) => page.entries)}
                threadID={moment.threadID}
              />
              {read.hasNextPage ? (
                <div className={pageStyles.actions}>
                  <Pressable
                    kind="plain"
                    size="medium"
                    label={read.isFetchingNextPage ? 'Loading…' : 'Show more'}
                    disabled={read.isFetchingNextPage}
                    onClick={() => {
                      void read.fetchNextPage();
                    }}
                    type="button"
                  />
                </div>
              ) : null}
            </section>

            <aside
              ref={details}
              tabIndex={-1}
              aria-label="About this moment"
              className={css({
                display: 'grid',
                gridTemplateColumns: 'minmax(0,1fr)',
                gap: '5',
                padding: '4',
                borderRadius: 'panel',
                backgroundColor: 'bg.card',
                borderWidth: '1px',
                borderColor: 'border.hairline',
                lg: {
                  position: 'sticky',
                  top: '3',
                  maxHeight: 'calc(100dvh - {sizes.appBar} - 3rem)',
                  overflowY: 'auto',
                },
              })}
            >
              <MomentNote moment={moment} />
              <MomentLinks memory={props.memory} moment={moment} />
              <MomentReflections
                moment={moment}
                reflections={pages.flatMap((page) => page.reflections)}
              />
              <div
                className={css({
                  display: 'flex',
                  gap: '3',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                })}
              >
                <MomentSystemSwitch moment={moment} />
                <span className={pageStyles.muted}>Every agent can see a system moment.</span>
              </div>
            </aside>
          </div>
        </article>
      )}
    </main>
  );
}

function MomentDates(props: MomentPartProps): ReactNode {
  const moment = props.moment;
  const owners = useItemOwners();

  return (
    <p className={pageStyles.muted}>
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
  );
}

function MomentOrigin(props: MomentPartProps): ReactNode {
  const origin = useThreadOrigin({ threadID: props.moment.threadID, atMs: null }).origin;

  return origin === null ? null : (
    <Link className={pageStyles.sectionLink} to={origin.to}>
      {origin.label}
    </Link>
  );
}
