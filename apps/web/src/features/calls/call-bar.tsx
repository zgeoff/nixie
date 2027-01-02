import { useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { CallControls } from './call-controls.tsx';
import { CallStatus } from './call-status.tsx';
import { isCallShown } from './is-call-shown.ts';
import { useCallSession } from './session/use-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';
import type { CallSnapshot } from './types.ts';
import { useThreadLink } from './use-thread-link.ts';

const bar = css({
  alignItems: 'center',
  backgroundColor: 'bg.waiting',
  justifyContent: 'center',
  borderBottomWidth: '1px',
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: '4',
  rowGap: '2',
  paddingBlock: '2',
  paddingInline: '4',
  overflowWrap: 'anywhere',
});

// The call of this tab, above every page but that of its thread, which shows the same itself.
export function CallBar(): ReactNode {
  const session = useCallSession();
  const snapshot = useCallSnapshot(session);
  const path = useLocation({ select: (location) => location.pathname });
  const linkThread = useThreadLink();
  const parentThreadID = snapshot.parentThreadID;

  if (!isCallShown(snapshot.phase) || parentThreadID === null) {
    return null;
  }

  const threadPath = linkThread?.(parentThreadID);

  if (path === threadPath) {
    return null;
  }

  return (
    <div aria-label="Call in progress" className={bar} role="region">
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '3',
          minWidth: '0',
          maxWidth: 'full',
          '& > a': { minWidth: '0', flexShrink: '0', maxWidth: '50%' },
        })}
      >
        <BarStatus snapshot={snapshot} />
        {threadPath === undefined ? null : <BackLink to={threadPath} label="Back to the call" />}
      </div>
      <CallControls session={session} />
    </div>
  );
}

interface BarStatusProps {
  readonly snapshot: CallSnapshot;
}

function BarStatus(props: BarStatusProps): ReactNode {
  const owners = useItemOwners();
  const agentName = owners.options.find((agent) => agent.agentID === props.snapshot.agentID)?.label;

  return <CallStatus agentName={agentName} snapshot={props.snapshot} />;
}
