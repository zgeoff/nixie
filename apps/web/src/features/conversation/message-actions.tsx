import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { focusRingStyles } from '../../system/design/focus-ring/focus-ring-styles.ts';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { subscribeToDismissal } from '../../system/shell/subscribe-to-dismissal.ts';

export interface MessageActionsProps {
  readonly atMs: number;
  readonly isYours: boolean;
  readonly disabled: boolean;
  readonly onForget: () => void;
  readonly original?:
    | { readonly isShown: boolean; readonly onChange: (show: boolean) => void }
    | undefined;
}

const control = css({
  display: 'grid',
  placeItems: 'center',
  width: '44px',
  height: '44px',
  borderRadius: 'full',
  color: 'textMuted',
  cursor: 'pointer',
  _expanded: { backgroundColor: 'bg.slip', color: 'text' },
  _hoverable: { _hover: { backgroundColor: 'bg.slip', color: 'text' } },
});

const panel = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  columnGap: '4',
  rowGap: '1',
  paddingInline: '3',
  paddingBlock: '2',
  scrollMarginBottom: '4rem',
  minHeight: '44px',
  marginBlock: '2',
  backgroundColor: 'bg.card',
  color: 'textMuted',
  borderRadius: 'panelField',
  width: 'fit-content',
  maxWidth: 'full',
  textStyle: 'note',
});

export function MessageActions(props: MessageActionsProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);

  // The original can be taller than the formatted message. Keep both actions clear of Back to latest.
  useLayoutEffect(() => {
    menuPanel.current?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, props.original?.isShown]);

  useEffect(() => {
    const menu = isOpen ? group.current : null;

    return subscribeToDismissal(menu, () => {
      setOpen(false);
    });
  }, [isOpen]);

  const position = props.isYours
    ? css({ position: 'absolute', insetInlineStart: '-44px', bottom: '0' })
    : css({ flexShrink: '0', height: { base: '32px', _touch: '44px' } });

  return (
    <div
      ref={group}
      className={css({ display: 'contents' })}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && isOpen) {
          event.stopPropagation();

          setOpen(false);
          button.current?.focus({ preventScroll: true });
        }
      }}
    >
      <button
        ref={button}
        className={cx(control, focusRingStyles, position)}
        aria-label="Message actions"
        title="Message actions"
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        <svg aria-hidden="true" width="20" height="6" viewBox="0 0 20 6" fill="currentColor">
          <circle cx="3" cy="3" r="2" />
          <circle cx="10" cy="3" r="2" />
          <circle cx="17" cy="3" r="2" />
        </svg>
      </button>
      {isOpen ? (
        <div className={panel} ref={menuPanel}>
          <ShownTime atMs={props.atMs} />
          {props.original === undefined ? null : (
            <TextAction
              size="quiet"
              onClick={() => {
                props.original?.onChange(!props.original.isShown);
              }}
            >
              {props.original.isShown ? 'Show formatted' : 'Show original'}
            </TextAction>
          )}
          <TextAction size="quiet" disabled={props.disabled} onClick={props.onForget}>
            Forget
          </TextAction>
        </div>
      ) : null}
    </div>
  );
}
