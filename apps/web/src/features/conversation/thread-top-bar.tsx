import type { ReactNode } from 'react';
import { use, useEffect, useId, useRef, useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { barPopoverStyles } from '../../system/shell/bar-popover-styles.ts';
import { PageToolsContext } from '../../system/shell/page-tools-context.ts';
import { subscribeToDismissal } from '../../system/shell/subscribe-to-dismissal.ts';
import { ThreadTitle } from './threads/thread-title.tsx';
import { ThreadsLink } from './threads/threads-link.tsx';
import type { ThreadRead } from './threads/types.ts';

const bar = css({
  alignItems: 'center',
  display: 'flex',
  flexShrink: '0',
  flexWrap: 'wrap',
  gap: '3',
  justifyContent: 'flex-end',
  marginInline: 'auto',
  maxWidth: '696px',
  minHeight: '14',
  paddingBlock: '2',
  '& > details': { flexShrink: '0' },
  paddingInline: '4',
  position: 'relative',
  width: 'full',
  '& > a': { _touch: { paddingBlock: '2.5' } },
});

const panel = cx(
  barPopoverStyles,
  css({
    scrollbarWidth: 'thin',
    width: 'calc(100% - 1.5rem)',
    maxWidth: '26rem',
    maxHeight: 'min(36rem, max(9rem, 100dvh - 12rem))',
    paddingInline: '4',
    gap: '2.5',
    top: 'calc(100% + 4px)',
    '&[data-people]': { insetInlineEnd: 'auto' },
    '&[data-options]': { insetInlineStart: 'auto' },
    '& > * + *': { borderTopWidth: '1px', borderColor: 'border.hairline', paddingTop: '2.5' },
  }),
);

const summary = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '9px',
  listStyle: 'none',
  '&::-webkit-details-marker': { display: 'none' },
  _after: {
    content: '""',
    width: '8px',
    height: '8px',
    borderInlineEndWidth: '2px',
    borderBottomWidth: '2px',
    borderColor: 'currentColor',
    transform: 'translateY(-2px) rotate(45deg)',
  },
  backgroundColor: 'surface',
  borderRadius: 'full',
  color: 'text',
  cursor: 'pointer',
  textStyle: 'menuPlace',
  minHeight: '44px',
  paddingBlock: '2',
  paddingInline: '3',
  _hover: { backgroundColor: 'bg.slip' },
  'details[open] > &': {
    backgroundColor: 'bg.slip',
    _after: { transform: 'translateY(2px) rotate(225deg)' },
  },
  whiteSpace: 'nowrap',
});

export interface ThreadTopBarProps {
  // the way back and the thread's subject
  readonly participants?: ReactNode;
  readonly thread: ThreadRead['thread'] | undefined;
  readonly people: readonly string[];

  // What other modules add: a control in the bar, or a row of their own under it.
  readonly panels?: ReactNode;

  // the controls you rarely need, which open over the messages
  readonly children: (isOpen: boolean, onClose: () => void) => ReactNode;
}

export function ThreadTopBar(props: ThreadTopBarProps): ReactNode {
  const tools = use(PageToolsContext);
  const title = useRef<HTMLHeadingElement>(null);
  const [isTruncated, setTruncated] = useState(false);
  const options = useRef<HTMLDetailsElement>(null);
  const people = useRef<HTMLDetailsElement>(null);
  const [showingPeople, setShowingPeople] = useState(false);
  const [hasShownPeople, setShownPeople] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const panelID = useId();
  const names = props.people.join(', ');

  const closeOptions = (): void => {
    const menu = options.current;

    if (menu !== null) {
      menu.open = false;
      menu.querySelector('summary')?.focus({ preventScroll: true });
    }
  };

  useEffect(() => {
    const menu = showingPeople ? people.current : options.current;
    const visible = isOpen || showingPeople ? menu : null;

    return subscribeToDismissal(visible, () => visible?.removeAttribute('open'));
  }, [isOpen, showingPeople]);

  return (
    <div
      className={bar}
      onKeyDown={(event) => {
        const menu = people.current?.open === true ? people.current : options.current;

        if (event.key === 'Escape' && menu?.open === true && !event.defaultPrevented) {
          event.stopPropagation();

          menu.open = false;
          menu.querySelector('summary')?.focus();
        }
      }}
    >
      <ThreadsLink />
      <div
        className={css({
          minWidth: '0',
          flex: '1',
          '@media (max-width: 26rem)': { display: 'contents' },
        })}
      >
        {props.thread === undefined ? null : (
          <ThreadTitle key={props.thread.threadID} headingRef={title} thread={props.thread} />
        )}
        {props.participants === undefined ? null : (
          <details
            className={css({ minWidth: '0', '@media (max-width: 26rem)': { flex: '1' } })}
            ref={people}
            onToggle={(event) => {
              if (event.target === event.currentTarget) {
                setShowingPeople(event.currentTarget.open);

                if (event.currentTarget.open) {
                  setShownPeople(true);
                }
              }
            }}
          >
            <summary
              role="button"
              onClick={() => {
                setShownPeople(true);
                options.current?.removeAttribute('open');
              }}
              aria-label={names === '' ? 'Participants' : `Participants: ${names}`}
              aria-controls={panelID}
              aria-expanded={showingPeople}
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '2',
                minWidth: '0',
                maxWidth: 'full',
                width: 'fit-content',
                listStyle: 'none',
                '&::-webkit-details-marker': { display: 'none' },
                color: 'textMuted',
                fontSize: 'sm',
                cursor: 'pointer',
                _hover: { color: 'link' },
                minHeight: '6',
              })}
            >
              <span
                aria-hidden="true"
                className={css({ display: 'flex', alignItems: 'center', paddingLeft: '1' })}
              >
                {props.people.slice(0, 3).map((name, index) => (
                  <span
                    key={`${index}-${name}`}
                    className={css({
                      backgroundColor: 'bright.sky',
                      width: '12px',
                      height: '12px',
                      borderWidth: '1px',
                      borderColor: 'border.block',
                      borderRadius: 'full',
                      marginLeft: '-1',
                      _even: { backgroundColor: 'bright.yellow' },
                      '&:nth-child(3)': { backgroundColor: 'bright.pink' },
                    })}
                  />
                ))}
              </span>
              <span className={css({ truncate: true })}>
                {names === '' ? 'Participants' : `With ${names}`}
              </span>
            </summary>
            <div className={panel} data-people="" id={panelID}>
              {hasShownPeople ? props.participants : null}
            </div>
          </details>
        )}
      </div>
      {props.panels}
      {tools === null ? null : (
        <div ref={tools} className={css({ display: 'flex', gap: '1', alignItems: 'center' })} />
      )}
      <details
        ref={options}
        onToggle={(event) => {
          if (event.target === event.currentTarget) {
            setOpen(event.currentTarget.open);

            const element = title.current;

            setTruncated(
              element !== null &&
                (element.scrollWidth > element.clientWidth ||
                  element.scrollHeight > element.clientHeight),
            );
          }
        }}
      >
        <summary
          className={summary}
          onClick={() => {
            people.current?.removeAttribute('open');
          }}
        >
          Options
        </summary>
        <div className={panel} data-options="">
          {isTruncated ? (
            <p
              className={css({
                textStyle: 'menuPlace',
                overflowWrap: 'anywhere',
              })}
            >
              {props.thread?.subject}
            </p>
          ) : null}
          {props.participants === undefined ? null : (
            <div>
              <button
                type="button"
                className={css({
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3',
                  textAlign: 'start',
                  width: 'full',
                  cursor: 'pointer',
                  minHeight: '44px',
                  textStyle: 'menuPlace',
                  _hover: { color: 'link' },
                })}
                onClick={() => {
                  options.current?.removeAttribute('open');
                  const roster = people.current;

                  if (roster !== null) {
                    setShownPeople(true);

                    roster.open = true;
                    roster.querySelector('summary')?.focus();
                  }
                }}
              >
                Participants
                <span
                  className={css({
                    truncate: true,
                    minWidth: '0',
                    fontSize: 'sm',
                    color: 'textMuted',
                  })}
                >
                  {names}
                </span>
                <span
                  aria-hidden="true"
                  className={css({
                    marginInlineStart: 'auto',
                    marginInlineEnd: '1',
                    width: '8px',
                    height: '8px',
                    borderBlockStartWidth: '2px',
                    borderInlineEndWidth: '2px',
                    transform: 'rotate(45deg)',
                    flexShrink: '0',
                  })}
                />
              </button>
            </div>
          )}
          {props.children(isOpen, closeOptions)}
        </div>
      </details>
    </div>
  );
}
