import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { match } from 'ts-pattern';
import { PictureBlock } from '../picture-block/picture-block.tsx';
import { TickBox } from '../tick-box/tick-box.tsx';
import type { MemoryItem } from '../types.ts';

const rowStyles = css({
  _phone: { alignItems: 'flex-start', gap: '14', minHeight: '[0]', paddingBlock: '10' },
  alignItems: 'center',
  display: 'flex',
  gap: '16',
  minHeight: '[52px]',
  paddingBlock: '14',
  position: 'relative',
});

const wordsStyles = css({
  _phone: { alignItems: 'stretch', flexDirection: 'column', gap: '3' },
  alignItems: 'center',
  display: 'flex',
  flex: '[1]',
  gap: '16',
  minWidth: '[0]',
});

// the button covers the whole row, below the tick box
const textStyles = css({
  _after: { borderRadius: 'tick', content: "''", inset: '0', position: 'absolute' },
  _focusVisible: {
    _after: {
      outlineColor: 'border.focus',
      outlineStyle: 'solid',
      outlineWidth: '[3px]',
    },
    outline: '[none]',
  },
  _hoverable: {
    _hover: {
      textDecorationLine: 'underline',
      textDecorationThickness: '[1.5px]',
      textUnderlineOffset: '[4px]',
    },
  },
  _phone: { textStyle: 'listWordsPhone' },
  backgroundColor: '[transparent]',
  color: 'text',
  cursor: 'pointer',
  flex: '[1]',
  minWidth: '[0]',
  overflowWrap: 'anywhere',
  padding: '0',
  textAlign: 'left',
  textStyle: 'listWords',
});

const tickStyles = css({ display: 'flex', position: 'relative', zIndex: 1 });

const markStyles = css({
  _phone: { display: 'none' },
  flexShrink: 0,
  height: '14',
  width: '20',
});

const detailStyles = css({
  _phone: { display: 'block', textStyle: 'note' },
  color: 'text.muted',
  display: 'flex',
  flexShrink: 0,
  gap: '16',
  textStyle: 'listDetail',
});

const originStyles = css({ _phone: { width: '[auto]' }, width: '[100px]' });
const monthStyles = css({ _phone: { width: '[auto]' }, width: '[80px]' });
const commaStyles = css({ _phone: { display: 'inline' }, display: 'none' });

export interface MemoryRowProps extends Omit<
  ComponentProps<'div'>,
  'children' | 'className' | 'style'
> {
  readonly isPicked?: boolean;
  readonly memory: MemoryItem;
  readonly onOpen: () => void;

  // shows the tick box
  readonly onPick?: (isPicked: boolean) => void;
}

// One memory in a list, whole, so most need no opening. A sky mark is nixie's own guess, and a yellow
// one is always on its mind.
export function MemoryRow(props: MemoryRowProps) {
  const { isPicked = false, memory, onOpen, onPick, ...divProps } = props;

  const origin = match(memory.origin)
    .with('email', () => 'from an email')
    .with('guess', () => 'my guess')
    .with('told', () => 'you told me')
    .with('web', () => 'from the web')
    .exhaustive();

  const guessTone = memory.origin === 'guess' ? 'sky' : null;
  const tone = memory.isKept ? 'yellow' : guessTone;

  return (
    <div {...divProps} className={rowStyles}>
      {onPick !== undefined && (
        <span className={tickStyles}>
          <TickBox isTicked={isPicked} label={`Pick: ${memory.text}`} onTick={onPick} />
        </span>
      )}
      <div className={wordsStyles}>
        <button className={textStyles} onClick={onOpen} type="button">
          {memory.text}
        </button>
        <svg aria-hidden="true" className={markStyles} viewBox="0 0 20 14">
          {tone !== null && (
            <PictureBlock border={2} height={14} radius={5} tone={tone} width={20} x={0} y={0} />
          )}
        </svg>
        <p className={detailStyles}>
          <span className={originStyles}>{origin}</span>
          <span className={commaStyles}>, </span>
          <span className={monthStyles}>{memory.learnedIn}</span>
        </p>
      </div>
    </div>
  );
}
