import { css } from '@heynixie/styled-system';
import { Ground } from './ground.tsx';

const meta = { title: 'Parts / Ground' };

export default meta;
const widthStyles = css({ width: '[320px]' });

export function Rest() {
  return (
    <div className={widthStyles}>
      <Ground />
    </div>
  );
}
