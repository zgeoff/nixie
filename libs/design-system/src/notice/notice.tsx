import type { ReactNode } from 'react';
import { css, cva } from '../styled-system/css';
import type { Tone } from '../types.ts';
import { isDrawn } from '../utils/is-drawn.ts';

const noticeStyles = cva({
  base: {
    alignItems: 'center',
    borderRadius: 'panelField',
    columnGap: '4',
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    minWidth: '0',
    overflowWrap: 'anywhere',
    padding: '14px',
    rowGap: '3',
  },
  variants: {
    tone: {
      plain: { backgroundColor: 'bg.slip' },
      sky: { backgroundColor: 'bg.waiting' },
      pink: { backgroundColor: 'bg.needsYou' },
      yellow: { backgroundColor: 'bg.kept' },
    },
  },
});

// Dark draws every box the same grey, so this carries the colour there.
const markStyles = cva({
  base: {
    borderRadius: 'tick',
    display: 'grid',
    flexShrink: 0,
    height: '22px',
    placeItems: 'center',
    textStyle: 'menuGroup',
    transform: 'rotate(-6deg)',
    width: '22px',
  },
  variants: {
    tone: {
      plain: { backgroundColor: 'bright.blank', color: 'text.onBright' },
      sky: { backgroundColor: 'bright.sky', color: 'text.onBright' },
      pink: { backgroundColor: 'bright.pink', color: 'text.onBright' },
      yellow: { backgroundColor: 'bright.yellow', color: 'text.onBright' },
    },
  },
});

const marks: Readonly<Record<Tone, string>> = { pink: '!', plain: 'i', sky: 'i', yellow: '!' };

// The mark stays on the first line of the words, however tall the action beside them is.
const bodyStyles = css({ display: 'flex', flex: '1 1 14rem', gap: '10px', minWidth: '0' });

const wordsStyles = css({
  display: 'flex',
  flex: '1',
  flexDirection: 'column',
  gap: '1',
  minWidth: '0',
  textStyle: 'reason',
});

interface NoticeProps {
  readonly tone: Tone;
  readonly title?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}

// Something to know before you go on. It is there when the page opens, so nothing announces it. Put
// one that appears later in an element with the role alert or status.
export function Notice(props: NoticeProps): ReactNode {
  const tone = props.tone;

  return (
    <div className={noticeStyles({ tone })}>
      <div className={bodyStyles}>
        <span aria-hidden="true" className={markStyles({ tone })}>
          {marks[tone]}
        </span>
        <div className={wordsStyles}>
          {isDrawn(props.title) && (
            <strong className={css({ textStyle: 'menuPlace' })}>{props.title}</strong>
          )}
          <div>{props.children}</div>
        </div>
      </div>
      {isDrawn(props.action) && <div className={css({ maxWidth: 'full' })}>{props.action}</div>}
    </div>
  );
}
