import { css } from '@heynixie/styled-system';
import { StatusChip } from './status-chip.tsx';

const meta = { title: 'Parts / Status chip' };

export default meta;
const roomStyles = css({ paddingTop: '[32px]' });

export function WaitingOnYou() {
  return (
    <div className={roomStyles}>
      <StatusChip isWaiting state="Waiting on you" />
    </div>
  );
}

export function Working() {
  return (
    <div className={roomStyles}>
      <StatusChip isWaiting={false} state="Working" />
    </div>
  );
}
