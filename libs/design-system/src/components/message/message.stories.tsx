import { css } from '@heynixie/styled-system';
import { Message } from './message.tsx';

const meta = { title: 'Parts / Message' };

export default meta;
const widthStyles = css({ width: '[664px]' });

export function Turn() {
  return (
    <div className={widthStyles}>
      <Message>ha, yes. and remind me to pack a towel</Message>
    </div>
  );
}

export function LongWords() {
  return (
    <div className={widthStyles}>
      <Message>
        can you look at what's on this week and move anything that clashes with the tiler, then tell
        me what you moved
      </Message>
    </div>
  );
}

export function Quote() {
  return (
    <div className={widthStyles}>
      <Message variant="quote">tiler's here all day thursday, so no bathroom</Message>
    </div>
  );
}
