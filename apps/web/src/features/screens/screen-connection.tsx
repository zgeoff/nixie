import { Loading, ReadFailure } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ScreenState } from './types.ts';

interface ScreenConnectionProps {
  readonly state: ScreenState;
}

// Floats over the last scene, which stays while the connection is away.
const note = css({
  backgroundColor: 'bg.card',
  color: 'text',
  textStyle: 'noteStrong',
  borderRadius: 'block',
  paddingBlock: '2',
  paddingInline: '3',
  insetBlockStart: '3',
  insetInlineStart: '3',
  maxWidth: 'calc(100% - 1.5rem)',
  position: 'absolute',
  zIndex: '1',
  pointerEvents: 'none',
});

export function ScreenConnection(props: ScreenConnectionProps) {
  const state = props.state;

  if (state.connection === 'open' && state.scene !== null) {
    return null;
  }

  const isRefused = state.connection === 'refused';

  const words = isRefused
    ? 'nixie refused this screen. Reload to try again.'
    : 'Connecting to nixie…';

  if (state.scene?.isOn === true) {
    return (
      <p className={note} role="status">
        {words}
      </p>
    );
  }

  return isRefused ? <ReadFailure>{words}</ReadFailure> : <Loading>{words}</Loading>;
}
