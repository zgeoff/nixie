import { css } from '@heynixie/design-system/css';
import { useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { BackLink } from '../../system/links/back-link.tsx';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { useKeptFocus } from '../../system/utils/use-kept-focus.ts';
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
  flexShrink: '0',
  borderBottomWidth: '1px',
  display: 'flex',
  columnGap: { base: '1.5', md: '4' },
  paddingBlock: '2',
  paddingInline: { base: '2', md: '4' },
  '& > a': { flexShrink: '0', alignSelf: 'center' },
  '@media (max-width: 40rem)': {
    '& > a > span:last-child': { srOnly: true },
  },
  overflowWrap: 'anywhere',
});

// The call of this tab, above every page but that of its thread, which shows the same itself.
export function CallBar(): ReactNode {
  const session = useCallSession();
  const snapshot = useCallSnapshot(session);
  const path = useLocation({ select: (location) => location.pathname });
  const linkThread = useThreadLink();
  const parentThreadID = snapshot.parentThreadID;
  const area = useRef<HTMLDivElement>(null);

  useKeptFocus(area);

  if (!isCallShown(snapshot.phase) || parentThreadID === null) {
    return null;
  }

  const threadPath = linkThread?.(parentThreadID);

  if (path === threadPath) {
    return null;
  }

  return (
    <div aria-label="Call in progress" className={bar} ref={area} role="region">
      {threadPath === undefined ? null : <BackLink to={threadPath} label="Back to the call" />}
      <div className={css({ flex: '1', minWidth: '0' })}>
        <BarStatus snapshot={snapshot} />
      </div>
      <CallControls session={session} compact />
    </div>
  );
}

interface BarStatusProps {
  readonly snapshot: CallSnapshot;
}

function BarStatus(props: BarStatusProps): ReactNode {
  const owners = useItemOwners();
  const agentName = owners.options.find((agent) => agent.agentID === props.snapshot.agentID)?.label;

  return <CallStatus compact agentName={agentName} snapshot={props.snapshot} />;
}
