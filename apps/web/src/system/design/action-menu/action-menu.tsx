import type { ReactNode } from 'react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { css, cx } from '../../../styled-system/css';
import { subscribeToDismissal } from '../../shell/subscribe-to-dismissal.ts';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';

interface MenuAction {
  readonly label: string;
  readonly onSelect: () => void;
  readonly disabled?: boolean;
}

interface ActionMenuProps {
  readonly label: string;
  readonly items: readonly MenuAction[];
}

const dots = css({
  display: 'inline-grid',
  placeItems: 'center',
  flexShrink: 0,
  width: { base: '9', _touch: '11' },
  height: { base: '8', _touch: '11' },
  borderRadius: 'round',
  color: 'text.muted',
  cursor: 'pointer',
  _expanded: { backgroundColor: 'bg.slip', color: 'text' },
  _hoverable: { _hover: { backgroundColor: 'bg.slip', color: 'text' } },
});

const panel = css({
  position: 'fixed',
  inset: 'auto',
  margin: 0,
  padding: '1',
  width: 'max-content',
  minWidth: '9rem',
  maxWidth: 'calc(100vw - 24px)',
  maxHeight: 'min(20rem, 50dvh)',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  zIndex: 10,
  backgroundColor: 'bg.card',
  color: 'text',
  borderColor: 'border.card',
  borderWidth: 'block',
  borderRadius: 'panelField',
  boxShadow: '3px 3px 0 {colors.bg.slip}',
});

const option = css({
  display: 'block',
  width: 'full',
  textAlign: 'start',
  textStyle: 'noteStrong',
  minHeight: { base: '9', _touch: '11' },
  paddingInline: '3',
  paddingBlock: '1',
  borderRadius: 'panelField',
  cursor: 'pointer',
  overflowWrap: 'anywhere',
  _hover: { backgroundColor: 'bg.slip' },
  _focusVisible: { backgroundColor: 'bright.sky', color: 'text.onBright', outline: 'none' },
  _disabled: { opacity: 0.5, cursor: 'default' },
});

export function ActionMenu(props: ActionMenuProps): ReactNode {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<'first' | 'last' | null>(null);

  const close = () => {
    setStart(null);
    trigger.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const button = trigger.current;
    const menu = panelRef.current;

    if (start === null || menu === null || button === null) {
      return () => {};
    }

    const view = button.ownerDocument.defaultView;

    if (view === null) {
      return () => {};
    }

    const position = () => {
      const rect = button.getBoundingClientRect();

      if (rect.bottom < 0 || rect.top > view.innerHeight) {
        setStart(null);

        return;
      }

      const gap = 6;
      const edge = 12;

      const left = Math.max(
        edge,
        Math.min(rect.right - menu.offsetWidth, view.innerWidth - menu.offsetWidth - edge),
      );

      const below = rect.bottom + gap;
      const above = rect.top - gap - menu.offsetHeight;

      menu.style.left = `${left}px`;
      menu.style.top = `${below + menu.offsetHeight + edge <= view.innerHeight ? below : Math.max(edge, above)}px`;
    };

    menu.showPopover?.();
    position();

    const items = listEnabled(menu);
    const index = start === 'last' ? -1 : 0;

    (items.at(index) ?? menu).focus({ preventScroll: true });

    const unsubscribe = subscribeToDismissal(
      menu,
      () => {
        setStart(null);
      },
      button,
    );

    view.addEventListener('scroll', position, true);
    view.addEventListener('resize', position);

    return () => {
      unsubscribe();

      view.removeEventListener('scroll', position, true);
      view.removeEventListener('resize', position);
    };
  }, [start]);

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={cx(dots, focusRingStyles)}
        aria-label={props.label}
        title={props.label}
        aria-expanded={start !== null}
        aria-haspopup="menu"
        aria-controls={start === null ? undefined : id}
        onClick={() => {
          const next = start === null ? 'first' : null;

          setStart(next);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();

            const next = event.key === 'ArrowUp' ? 'last' : 'first';

            setStart(next);
          }
        }}
      >
        <svg aria-hidden="true" width="20" height="6" viewBox="0 0 20 6" fill="currentColor">
          <circle cx="3" cy="3" r="2" />
          <circle cx="10" cy="3" r="2" />
          <circle cx="17" cy="3" r="2" />
        </svg>
      </button>
      {start === null ? null : (
        <div
          id={id}
          className={panel}
          role="menu"
          popover="manual"
          tabIndex={-1}
          ref={panelRef}
          aria-label={props.label}
          onKeyDown={(event) => {
            const key = event.key;

            if (key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();

              close();
            }

            if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'Home' || key === 'End') {
              event.preventDefault();

              const items = listEnabled(event.currentTarget);

              if (items.length === 0) {
                return;
              }

              const current =
                event.target instanceof HTMLButtonElement ? items.indexOf(event.target) : -1;

              const indices = {
                Home: 0,
                End: -1,
                ArrowUp: current - 1,
                ArrowDown: (current + 1) % items.length,
              };

              items.at(indices[key])?.focus();
            }
          }}
        >
          {props.items.map((item) => (
            <button
              className={option}
              type="button"
              role="menuitem"
              key={item.label}
              disabled={item.disabled}
              tabIndex={-1}
              onClick={() => {
                close();

                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function listEnabled(menu: HTMLElement) {
  return [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
}
