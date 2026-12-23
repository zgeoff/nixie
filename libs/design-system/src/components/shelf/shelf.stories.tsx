import { css } from '@heynixie/styled-system';
import type { ShelfProps } from './shelf.tsx';
import { Shelf } from './shelf.tsx';

const meta = { title: 'Parts / Shelf' };

export default meta;
const widthStyles = css({ width: '[366px]' });

const memories = [
  buildStoryMemory('penicillin', 'No penicillin', 'user', true),
  buildStoryMemory('swims', 'Swims before work', 'nixie', false),
  buildStoryMemory('window', 'Window seat, always', 'user', false),
];

export function Rest() {
  return <ShownShelf matchingIDs={null} openID={null} />;
}

export function Open() {
  return <ShownShelf matchingIDs={null} openID="window" />;
}

export function Searching() {
  return <ShownShelf matchingIDs={['swims']} openID={null} />;
}

interface ShownShelfProps {
  readonly matchingIDs: ShelfProps['matchingIDs'];
  readonly openID: ShelfProps['openID'];
}

function ShownShelf(props: ShownShelfProps) {
  return (
    <div className={widthStyles}>
      <Shelf
        matchingIDs={props.matchingIDs}
        memories={memories}
        name="You"
        onOpen={() => {}}
        openID={props.openID}
      />
    </div>
  );
}

function buildStoryMemory(id: string, title: string, owner: 'nixie' | 'user', isPinned: boolean) {
  return { id, isPinned, owner, source: '', text: title, title, words: '' };
}
