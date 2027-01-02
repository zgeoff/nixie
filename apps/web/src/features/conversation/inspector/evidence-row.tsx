import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';

interface EvidenceRowProps {
  readonly label: string;
  readonly title: string;
  readonly preview?: string | undefined;
  readonly tone: 'sky' | 'yellow' | 'blank';
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}

const trigger = css({
  display: 'grid',
  gridTemplateColumns: '20px minmax(0,1fr) 10px',
  alignItems: 'center',
  gap: '3',
  width: 'full',
  cursor: 'pointer',
  textAlign: 'start',
  paddingBlock: '3',
  minHeight: '48px',
  textStyle: 'menuPlace',
  _hover: { color: 'link' },
  _after: {
    content: '""',
    width: '8px',
    height: '8px',
    borderTopWidth: '2px',
    borderRightWidth: '2px',
    borderColor: 'textMuted',
    transform: 'rotate(45deg)',
  },
  _expanded: { _after: { transform: 'rotate(135deg)' } },
});

export function EvidenceRow(props: EvidenceRowProps) {
  return (
    <section className={css({ borderTopWidth: '1px', borderColor: 'border.hairline' })}>
      <h3>
        <button
          type="button"
          aria-label={props.label}
          aria-expanded={props.expanded}
          className={trigger}
          onClick={props.onToggle}
        >
          <span
            aria-hidden="true"
            data-tone={props.tone}
            className={css({
              width: '20px',
              height: '14px',
              borderRadius: '6px',
              borderWidth: 'thin',
              borderColor: 'border.block',
              backgroundColor: 'bright.sky',
              '&[data-tone=yellow]': { backgroundColor: 'bright.yellow' },
              '&[data-tone=blank]': { backgroundColor: 'bright.blank' },
            })}
          />
          <span className={css({ minWidth: '0' })}>
            <span>{props.title}</span>
            {!props.expanded && props.preview !== undefined ? (
              <span
                className={css({
                  display: 'block',
                  textStyle: 'note',
                  color: 'textMuted',
                  truncate: true,
                  marginTop: '1',
                })}
              >
                {props.preview}
              </span>
            ) : null}
          </span>
        </button>
      </h3>
      {props.expanded ? (
        <div className={css({ paddingBottom: '3', overflowWrap: 'anywhere' })}>
          {props.children}
        </div>
      ) : null}
    </section>
  );
}
