import { css } from '@heynixie/styled-system';
import { SlippedCard } from './slipped-card.tsx';

const meta = { title: 'Parts / Slipped card' };

export default meta;
const insideStyles = css({ padding: '20', textStyle: 'field' });

export function Card() {
  return (
    <SlippedCard variant="card">
      <div className={insideStyles}>A card</div>
    </SlippedCard>
  );
}

export function Panel() {
  return (
    <SlippedCard variant="panel">
      <div className={insideStyles}>A panel</div>
    </SlippedCard>
  );
}

export function Bubble() {
  return (
    <SlippedCard variant="bubble">
      <div className={insideStyles}>a bubble</div>
    </SlippedCard>
  );
}
