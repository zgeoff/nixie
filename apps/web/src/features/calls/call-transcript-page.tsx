import { Empty, Loading, Notice, PageHeader } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallWords } from './call-words.tsx';
import { formatRingOver } from './format-ring-over.ts';
import { isCallShown } from './is-call-shown.ts';
import { useCallSession } from './session/use-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';
import { useThreadLink } from './use-thread-link.ts';

// The words scroll inside the page, so the newest stay in view while the call runs.
const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  height: 'full',
  marginInline: 'auto',
  maxWidth: '4xl',
  minHeight: '16rem',
  minWidth: '0',
  overflowWrap: 'anywhere',
  padding: { base: '4', md: '6' },
  width: 'full',
});

// What was said on one call, which the report of the call links to.
export function CallTranscriptPage(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const nixie = useNixieClient();
  const linkThread = useThreadLink();
  const snapshot = useCallSnapshot(useCallSession());
  const inBar = snapshot.callID === params['callID'] && isCallShown(snapshot.phase);

  const read = useQuery(
    buildOperationQuery(nixie, 'calls.read', { callID: params['callID'] ?? '' }),
  );

  const asked = read.data?.asked;
  const owners = useItemOwners();
  const agentName = owners.options.find((agent) => agent.agentID === asked?.agentID)?.label;
  const reason = asked?.summaryReason ?? '';
  const isKnown = asked !== undefined && asked !== null;
  const outcome = isKnown && asked.state === 'ended' ? formatRingOver(asked) : undefined;
  const people = agentName === undefined ? undefined : `You and ${agentName}`;
  const facts = [people, outcome].filter((fact) => fact !== undefined).join(' · ');

  return (
    <main className={page}>
      <PageHeader
        back={
          inBar || read.isPending ? null : (
            <BackLink
              {...(isKnown && linkThread !== undefined
                ? { label: 'Back to the thread', to: linkThread(asked.parentThreadID) }
                : { label: 'Back to Yap', to: '/' })}
            />
          )
        }
        facts={inBar || !isKnown ? null : facts}
        title="Call transcript"
      />
      {read.isPending ? <Loading>Loading the call…</Loading> : null}
      <ReadProblem read={read}>The call did not load.</ReadProblem>
      {reason === '' ? null : <Notice tone="plain">{reason}</Notice>}
      {asked === null ? <Empty>nixie has no record of that call.</Empty> : null}
      {asked === undefined || asked === null ? null : (
        <Transcript
          key={asked.threadID}
          agentName={agentName}
          hasEnded={asked.state === 'ended'}
          threadID={asked.threadID}
        />
      )}
    </main>
  );
}

interface TranscriptProps {
  readonly agentName: string | undefined;
  readonly hasEnded: boolean;
  readonly threadID: string;
}

function Transcript(props: TranscriptProps): ReactNode {
  // Hanging up must not take a reader back to the first page.
  const [newestFirst] = useState(!props.hasEnded);

  return (
    <div
      data-follow={newestFirst || undefined}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        flex: '1',
        minHeight: '0',
        overflowY: 'auto',
        scrollbarWidth: 'thin',
        paddingInline: '1',
        '&[data-follow]': { flexDirection: 'column-reverse' },
        '& > section': { flexShrink: '0', width: 'full' },
      })}
    >
      <CallWords {...props} isNewestFirst={newestFirst} />
    </div>
  );
}
