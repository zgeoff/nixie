import { css } from '@heynixie/design-system/css';
import type { ScreenState } from './types.ts';

interface ScreenConnectionProps {
  readonly state: ScreenState;
}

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

  return (
    <p className={state.scene?.isOn === true ? note : undefined} role="status">
      {state.connection === 'refused'
        ? 'nixie refused this screen. Reload to try again.'
        : 'Connecting to nixie…'}
    </p>
  );
}
