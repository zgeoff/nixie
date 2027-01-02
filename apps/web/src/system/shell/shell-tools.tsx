import type { ReactNode, Ref } from 'react';
import { createPortal } from 'react-dom';
import { css } from '../../styled-system/css';
import { MoreButton } from '../design/more-button/more-button.tsx';
import { AgentWindow } from './agent-window.tsx';

interface ShellToolsProps {
  readonly label: 'Menu' | 'Session controls';
  readonly destination: HTMLDivElement | null;
  readonly hasWindow: boolean;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly buttonRef: Ref<HTMLButtonElement>;
}

const sessionButton = css({
  anchorName: '--session-tools',
  color: 'text',
  backgroundColor: 'surface',
  minWidth: '40px',
  minHeight: '40px',
});

const menuButton = css({
  backgroundColor: 'surface',
  borderRadius: 'full',
  fontFamily: 'name',
  fontWeight: 'semibold',
  minHeight: '9',
  _hover: { backgroundColor: 'slip' },
  cursor: 'pointer',
  flexShrink: '0',
  _disabled: { cursor: 'default', opacity: 0.5 },
  fontSize: 'sm',
  paddingBlock: '1',
  paddingInline: '3',
});

export function ShellTools(props: ShellToolsProps): ReactNode {
  const menuTrigger = {
    'aria-expanded': props.isOpen,
    'aria-haspopup': 'dialog',
    'aria-label': props.label,
    title: props.label,
    onClick: props.onOpen,
    ref: props.buttonRef,
  } as const;

  const shellTools = (
    <>
      {props.hasWindow ? <AgentWindow /> : null}
      {props.label === 'Session controls' ? (
        <MoreButton {...menuTrigger} className={sessionButton} />
      ) : (
        <button {...menuTrigger} type="button" className={menuButton}>
          Menu
        </button>
      )}
    </>
  );

  return props.destination === null ? shellTools : createPortal(shellTools, props.destination);
}
