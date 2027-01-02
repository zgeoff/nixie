import type { ComponentProps } from 'react';
import { css } from '../../../styled-system/css';
import { SlippedCard } from '../slipped-card/slipped-card.tsx';

// the padding on the right and the bottom is the room the bubble's slip needs
const rowStyles = css({
  display: 'flex',
  maxWidth: 'full',
  paddingBottom: 'slipY',
  paddingRight: 'slipX',
  justifyContent: 'flex-end',
});

// Centre the words between the top of the coloured fill and the bottom of the outline.
const wordsStyles = css({
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  _phone: { textStyle: 'messagePhone' },
  paddingTop: '17px',
  paddingBottom: '9px',
  paddingLeft: '23px',
  paddingRight: '19px',
  textStyle: 'message',
});

type MessageBubbleProps = Omit<ComponentProps<'div'>, 'className' | 'style'>;

// the user's own words
export function MessageBubble(props: MessageBubbleProps) {
  const { children, ...divProps } = props;

  return (
    <div {...divProps} className={rowStyles}>
      <SlippedCard variant="bubble">
        <div className={wordsStyles}>{children}</div>
      </SlippedCard>
    </div>
  );
}
