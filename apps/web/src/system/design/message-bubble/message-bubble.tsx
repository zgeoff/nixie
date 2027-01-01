import type { ComponentProps } from 'react';
import { cva } from '../../../styled-system/css';
import { SlippedCard } from '../slipped-card/slipped-card.tsx';

// the padding on the right and the bottom is the room the bubble's slip needs
const rowStyles = cva({
  base: { display: 'flex', maxWidth: 'full', paddingBottom: 'slipY', paddingRight: 'slipX' },
  variants: {
    variant: { quote: { justifyContent: 'flex-start' }, turn: { justifyContent: 'flex-end' } },
  },
});

const wordsStyles = cva({
  base: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  variants: {
    variant: {
      quote: {
        _phone: {
          paddingBlock: '8px',
          paddingInline: '13px',
          textStyle: 'reason',
        },
        paddingBlock: '10px',
        paddingInline: '19px',
        textStyle: 'listWords',
      },
      turn: {
        _phone: { textStyle: 'messagePhone' },
        paddingBlock: '13px',
        paddingLeft: '23px',
        paddingRight: '19px',
        textStyle: 'message',
      },
    },
  },
});

interface MessageBubbleProps extends Omit<ComponentProps<'div'>, 'className' | 'style'> {
  readonly variant?: 'quote' | 'turn';
}

// the user's own words
export function MessageBubble(props: MessageBubbleProps) {
  const { children, variant = 'turn', ...divProps } = props;

  return (
    <div {...divProps} className={rowStyles({ variant })}>
      <SlippedCard variant="bubble">
        <div className={wordsStyles({ variant })}>{children}</div>
      </SlippedCard>
    </div>
  );
}
