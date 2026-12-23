import { css } from '@heynixie/styled-system';
import { OpenMemory } from './open-memory.tsx';

const meta = { title: 'Parts / Open memory' };

export default meta;
const roomStyles = css({ paddingTop: '18' });

export function WithAnEnd() {
  return <ShownMemory isPinned={false} until="True until Thursday evening." />;
}

export function Pinned() {
  return <ShownMemory isPinned />;
}

interface ShownMemoryProps {
  readonly isPinned: boolean;
  readonly until?: string;
}

// press Forget to see it ask
function ShownMemory(props: ShownMemoryProps) {
  return (
    <div className={roomStyles}>
      <OpenMemory
        memory={{
          id: 'bathroom',
          isPinned: props.isPinned,
          owner: 'nixie',
          source: 'I worked it out from what you said on Monday',
          text: "There's no shower at home until the tiler finishes on Thursday evening.",
          title: "Bathroom's being retiled",
          words: "tiler's here all day thursday, so no bathroom",
          ...(props.until !== undefined && { until: props.until }),
        }}
        onForget={() => {}}
        onPin={() => {}}
        onPutAway={() => {}}
      />
    </div>
  );
}
