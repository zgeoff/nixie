import { css } from '@heynixie/styled-system';
import { NixieCard } from './nixie-card.tsx';

const meta = { title: 'Parts / Nixie card' };

export default meta;
const roomStyles = css({ paddingTop: '[46px]' });

export function TasksUnderWay() {
  return (
    <div className={roomStyles}>
      <NixieCard
        onCall={() => {}}
        onFullView={() => {}}
        state="Comparing three grout colours"
        tasks={3}
      />
    </div>
  );
}

export function Idle() {
  return (
    <div className={roomStyles}>
      <NixieCard onCall={() => {}} onFullView={() => {}} state="Nothing to do" tasks={0} />
    </div>
  );
}

export function LongWords() {
  return (
    <div className={roomStyles}>
      <NixieCard
        onCall={() => {}}
        onFullView={() => {}}
        state="Comparing grout colours against the old tiles in the hall"
        tasks={1}
      />
    </div>
  );
}
