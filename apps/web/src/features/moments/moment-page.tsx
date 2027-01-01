import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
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
    <main className={pageStyles.page}>
      <BackLink search to="/moments" label="Moments" />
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
              display: 'flex',
              gap: '3',
              alignItems: 'center',
              flexWrap: 'wrap',
              borderBottomWidth: '1px',
              borderColor: 'border.hairline',
              paddingBottom: '4',
            })}
          >
            <MomentSystemSwitch moment={moment} />
            <span className={pageStyles.muted}>
              Mark this moment as system to share it with every agent.
            </span>
          </div>
          <MomentNote moment={moment} />
          <MomentReflections
            moment={moment}
            reflections={pages.flatMap((page) => page.reflections)}
          />
          <MomentLinks memory={props.memory} moment={moment} />
          <section aria-label="The conversation" className={pageStyles.stack}>
            <div className={pageStyles.rowHeader}>
              <h2 className={pageStyles.subheading}>The conversation</h2>
              <MomentOrigin moment={moment} />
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
          <MomentEdges moment={moment} />
          <div
            className={css({
              borderTopWidth: '1px',
              borderColor: 'border.hairline',
              paddingTop: '4',
            })}
          >
            {forget}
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
