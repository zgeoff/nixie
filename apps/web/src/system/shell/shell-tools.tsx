import { MoreButton, Pressable } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode, Ref } from 'react';
import { createPortal } from 'react-dom';
import { AgentWindow } from './agent-window.tsx';

interface ShellToolsProps {
  readonly label: 'Menu' | 'Session controls';
  readonly destination: HTMLDivElement | null;
  readonly hasWindow: boolean;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly buttonRef: Ref<HTMLButtonElement>;
}

const sessionButton = css({ anchorName: '--session-tools' });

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
        <Pressable {...menuTrigger} kind="quiet" label="Menu" size="small" />
      )}
    </>
  );

  return props.destination === null ? shellTools : createPortal(shellTools, props.destination);
}
