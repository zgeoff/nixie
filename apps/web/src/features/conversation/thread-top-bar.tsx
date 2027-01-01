import type { ReactNode } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { barPopoverStyles } from '../../system/shell/bar-popover-styles.ts';
import { subscribeToDismissal } from '../../system/shell/subscribe-to-dismissal.ts';
import { ThreadsLink } from './threads/threads-link.tsx';

const heading = css({
  textStyle: 'listTitle',
  _phone: { textStyle: 'listTitlePhone' },
  truncate: true,
});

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
    '&[data-people]': { maxWidth: '26rem', top: 'calc(100% + 4px)' },
    '& > * + *': { borderTopWidth: '1px', borderColor: 'border', paddingTop: '3' },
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
  readonly subject?: string | undefined;
  readonly people: readonly string[];

  // What other modules add: a control in the bar, or a row of their own under it.
  readonly panels?: ReactNode;

  // the controls you rarely need, which open over the messages
  readonly children: ReactNode;
}

export function ThreadTopBar(props: ThreadTopBarProps): ReactNode {
  const title = useRef<HTMLHeadingElement>(null);
  const [isTruncated, setTruncated] = useState(false);
  const options = useRef<HTMLDetailsElement>(null);
  const people = useRef<HTMLDetailsElement>(null);
  const [showingPeople, setShowingPeople] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const panelID = useId();
  const names = props.people.join(', ');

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
      <div className={css({ minWidth: '0', flex: '1' })}>
        {props.subject === undefined ? null : (
          <h1 ref={title} className={heading} title={props.subject}>
            {props.subject}
          </h1>
        )}
        {props.participants === undefined ? null : (
          <details
            ref={people}
            onToggle={(event) => {
              if (event.target === event.currentTarget) {
                setShowingPeople(event.currentTarget.open);
              }
            }}
          >
            <summary
              role="button"
              onClick={() => {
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
              <div className={css({ paddingInline: '4' })}>{props.participants}</div>
            </div>
          </details>
        )}
      </div>
      {props.panels}
      <details
        ref={options}
        onToggle={(event) => {
          if (event.target === event.currentTarget) {
            setOpen(event.currentTarget.open);

            const element = title.current;

            setTruncated(element !== null && element.scrollWidth > element.clientWidth);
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
        <div className={panel}>
          {isTruncated ? (
            <p
              className={css({
                paddingInline: '4',
                textStyle: 'menuPlace',
                overflowWrap: 'anywhere',
              })}
            >
              {props.subject}
            </p>
          ) : null}
          {props.participants === undefined ? null : (
            <div className={css({ paddingInline: '4' })}>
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
              </button>
            </div>
          )}
          {props.children}
        </div>
      </details>
    </div>
  );
}
