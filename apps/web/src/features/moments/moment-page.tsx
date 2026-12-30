import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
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
        <Link className={pageStyles.link} to="/moments">
          Back to the moments
        </Link>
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
      <Link className={pageStyles.link} to="/moments">
        Moments
      </Link>
      {read.isPending ? <p className={pageStyles.muted}>Loading the moment…</p> : null}
      {read.isError ? (
        <p role="alert">The moment did not load. {describeRequestError(read.error)}</p>
      ) : null}
      {refusal === 'damaged' ? forget : null}
      {moment === undefined ? null : (
        <article aria-label={moment.title} className={pageStyles.stack}>
          <MomentTitle moment={moment} />
          <MomentDates moment={moment} />
          <MomentSystemSwitch moment={moment} />
          <MomentNote moment={moment} />
          <MomentReflections
            moment={moment}
            reflections={pages.flatMap((page) => page.reflections)}
          />
          <MomentLinks memory={props.memory} moment={moment} />
          <section aria-label="The conversation" className={pageStyles.stack}>
            <h2 className={pageStyles.subheading}>The conversation</h2>
            <MomentEntries
              entries={pages.flatMap((page) => page.entries)}
              threadID={moment.threadID}
            />
            {read.hasNextPage ? (
              <button
                className={pageStyles.button}
                disabled={read.isFetchingNextPage}
                onClick={() => {
                  void read.fetchNextPage();
                }}
                type="button"
              >
                {read.isFetchingNextPage ? 'Loading…' : 'Show more'}
              </button>
            ) : null}
          </section>
          <MomentEdges moment={moment} />
          {forget}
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
