import { css } from '@heynixie/styled-system';
import { Icon } from './icon.tsx';

const meta = { title: 'Parts / Icon' };

export default meta;
const rowStyles = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '24' });

export function All() {
  return (
    <div className={rowStyles}>
      <Icon name="add" size="26" />
      <Icon name="call" size="24" />
      <Icon name="menu" size="22" />
      <Icon name="mic" size="24" />
      <Icon name="search" size="22" />
      <Icon name="back" size="20" />
      <Icon name="close" size="20" />
      <Icon name="download" size="20" />
      <Icon name="tick" size="17" />
    </div>
  );
}
