import { css } from '@heynixie/styled-system';
import type { MemoryItem } from '../types.ts';
import { MemoryCard } from './memory-card.tsx';

const meta = { title: 'Parts / Memory card' };

export default meta;
const widthStyles = css({ width: '[868px]' });

const memory: MemoryItem = {
  id: 'hedge',
  isKept: false,
  isPutAway: false,
  learnedIn: 'March',
  learnedOn: '4 March',
  origin: 'told',
  quote: 'cut the hedge in march, not after',
  text: 'The hedge gets cut in March, before the birds come back.',
};

export function Open() {
  return <Example memory={memory} />;
}

export function PutAway() {
  return <Example memory={{ ...memory, isPutAway: true }} />;
}

interface ExampleProps {
  readonly memory: MemoryItem;
}

function Example(props: ExampleProps) {
  return (
    <div className={widthStyles}>
      <MemoryCard
        memory={props.memory}
        onClose={() => {}}
        onForget={() => {}}
        onKeep={() => {}}
        onPutAway={() => {}}
        onSave={() => {}}
        onSeeOrigin={() => {}}
        onSetEnd={() => {}}
        onShowRelated={() => {}}
        related={{ count: 2, words: 'the hedge' }}
      />
    </div>
  );
}
