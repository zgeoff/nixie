import { css } from '@heynixie/styled-system';
import { useState } from 'react';
import type { Memory } from '../types.ts';
import { MemoryRow } from './memory-row.tsx';

const meta = { title: 'Parts / Memory row' };

export default meta;
const widthStyles = css({ width: '[840px]' });

const memory: Memory = {
  id: 'hedge',
  isKept: false,
  isPutAway: false,
  learnedIn: 'March',
  learnedOn: '4 March',
  quote: 'cut the hedge in march, not after',
  source: 'told',
  text: 'The hedge gets cut in March, before the birds come back.',
};

export function EachMark() {
  const [isPicked, setIsPicked] = useState(true);

  return (
    <div className={widthStyles}>
      <MemoryRow isPicked={isPicked} memory={memory} onOpen={() => {}} onPick={setIsPicked} />
      <MemoryRow memory={{ ...memory, source: 'guess' }} onOpen={() => {}} />
      <MemoryRow memory={{ ...memory, isKept: true }} onOpen={() => {}} />
    </div>
  );
}
