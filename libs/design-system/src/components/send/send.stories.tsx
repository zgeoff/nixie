import { css } from '@heynixie/styled-system';
import { Send } from './send.tsx';

const meta = { title: 'Parts / Send' };

export default meta;
const rowStyles = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '24' });

export function Rest() {
  return <Send />;
}

export function States() {
  return (
    <div className={rowStyles}>
      <Send data-hover />
      <Send data-active />
      <Send data-focus-visible />
      <Send disabled />
    </div>
  );
}
