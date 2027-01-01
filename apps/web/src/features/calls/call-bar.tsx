import { Link, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CallControls } from './call-controls.tsx';
import { CallTime } from './call-time.tsx';
import { formatCallStatus } from './format-call-status.ts';
import { isCallShown } from './is-call-shown.ts';
import { useCallSession } from './session/use-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

const bar = css({
  alignItems: 'center',
  backgroundColor: 'bg.waiting',
  textStyle: 'listWords',
  _phone: { rowGap: '6px', textStyle: 'listWordsPhone' },
  borderBottomWidth: '1px',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '3',
  paddingBlock: '2',
  paddingInline: '4',
  position: 'sticky',
  top: '0',
  zIndex: '20',
});

// The call of this tab, above every page but the Calls page, which shows the same itself.
export function CallBar(): ReactNode {
  const session = useCallSession();
  const snapshot = useCallSnapshot(session);
  const path = useLocation({ select: (location) => location.pathname });

  if (!isCallShown(snapshot.phase) || path === '/calls') {
    return null;
  }

  return (
    <div aria-label="Call in progress" className={bar} role="region">
      <strong>On a call</strong>
      <span role="status">{formatCallStatus(snapshot)}</span>
      {snapshot.startedAtMs === null ? null : <CallTime startedAtMs={snapshot.startedAtMs} />}
      <Link className={pageStyles.link} to="/calls">
        Back to the call
      </Link>
      <CallControls session={session} />
    </div>
  );
}
