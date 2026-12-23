import { css } from '@heynixie/styled-system';
import { useState } from 'react';
import { SearchField } from './search-field.tsx';

const meta = { title: 'Parts / Search field' };

export default meta;
const widthStyles = css({ width: '[400px]' });

export function Empty() {
  return <Example initialWords="" />;
}

export function Typed() {
  return <Example initialWords="thursday" />;
}

interface ExampleProps {
  readonly initialWords: string;
}

function Example(props: ExampleProps) {
  const [words, setWords] = useState(props.initialWords);

  return (
    <div className={widthStyles}>
      <SearchField label="Find a memory" onSearch={setWords} words={words} />
    </div>
  );
}
