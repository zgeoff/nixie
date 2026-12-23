import { css } from '@heynixie/styled-system';
import { useState } from 'react';
import { TickBox } from './tick-box.tsx';

const meta = { title: 'Parts / Tick box' };

export default meta;
const rowStyles = css({ display: 'flex', gap: '24' });

export function EmptyAndTicked() {
  return (
    <div className={rowStyles}>
      <Example isTickedFirst={false} />
      <Example isTickedFirst />
    </div>
  );
}

interface ExampleProps {
  readonly isTickedFirst: boolean;
}

function Example(props: ExampleProps) {
  const [isTicked, setIsTicked] = useState(props.isTickedFirst);

  return <TickBox isTicked={isTicked} label="Pick this one" onTick={setIsTicked} />;
}
