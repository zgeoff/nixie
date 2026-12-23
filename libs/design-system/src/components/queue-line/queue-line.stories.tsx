import { css } from '@heynixie/styled-system';
import { QueueLine } from './queue-line.tsx';

const meta = { title: 'Parts / Queue line' };

export default meta;
const widthStyles = css({ width: '[586px]' });

export function Waiting() {
  return (
    <div className={widthStyles}>
      <QueueLine count={3} onSeeAll={() => {}} />
    </div>
  );
}
