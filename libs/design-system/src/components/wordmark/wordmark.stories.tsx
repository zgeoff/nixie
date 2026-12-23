import { css } from '@heynixie/styled-system';
import { Wordmark } from './wordmark.tsx';

const meta = { title: 'Parts / Wordmark' };

export default meta;
const rowStyles = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '24' });

export function Sizes() {
  return (
    <div className={rowStyles}>
      <Wordmark size="large" />
      <Wordmark size="small" />
    </div>
  );
}
