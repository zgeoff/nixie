import { css } from '@heynixie/styled-system';
import { NixieChip } from './nixie-chip.tsx';

const meta = { title: 'Parts / Nixie chip' };

export default meta;
const roomStyles = css({ paddingTop: '[32px]' });

export function WaitingOnYou() {
  return (
    <div className={roomStyles}>
      <NixieChip isWaiting state="Waiting on you" />
    </div>
  );
}

export function Working() {
  return (
    <div className={roomStyles}>
      <NixieChip isWaiting={false} state="Working" />
    </div>
  );
}
