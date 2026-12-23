import { css } from '@heynixie/styled-system';
import { MessageBubble } from './message-bubble.tsx';

const meta = { title: 'Parts / Message bubble' };

export default meta;
const widthStyles = css({ width: '[664px]' });

export function Turn() {
  return (
    <div className={widthStyles}>
      <MessageBubble>ha, yes. and remind me to pack a towel</MessageBubble>
    </div>
  );
}

export function LongWords() {
  return (
    <div className={widthStyles}>
      <MessageBubble>
        can you look at what's on this week and move anything that clashes with the tiler, then tell
        me what you moved
      </MessageBubble>
    </div>
  );
}

export function Quote() {
  return (
    <div className={widthStyles}>
      <MessageBubble variant="quote">tiler's here all day thursday, so no bathroom</MessageBubble>
    </div>
  );
}
