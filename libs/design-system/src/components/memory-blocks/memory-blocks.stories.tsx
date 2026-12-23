import { css } from '@heynixie/styled-system';
import { MemoryBlocks } from './memory-blocks.tsx';

const meta = { title: 'Parts / Memory blocks' };

export default meta;
const widthStyles = css({ width: '[700px]' });

const names = [
  'Short answers first',
  'No phone calls at lunch',
  'Prices with tax',
  'Trains over planes',
  'Ask before booking',
  'Quiet on Sundays',
  'Two reminders, then stop',
  'Celsius, always',
  'Names before numbers',
];

const memories = names.map((name) => ({ id: name, name }));

export function WithRoom() {
  return (
    <div className={widthStyles}>
      <MemoryBlocks maxRows={2} memories={memories.slice(0, 5)} onOpen={() => {}} roomLeft={34} />
    </div>
  );
}

export function TooMany() {
  return (
    <div className={widthStyles}>
      <MemoryBlocks
        maxRows={2}
        memories={memories}
        onOpen={() => {}}
        onSeeAll={() => {}}
        roomLeft={30}
      />
    </div>
  );
}
