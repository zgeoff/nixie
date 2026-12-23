import { css } from '@heynixie/styled-system';
import { SearchField } from './search-field.tsx';

const meta = { title: 'Parts / Search field' };

export default meta;
const widthStyles = css({ width: '[400px]' });

export function Empty() {
  return (
    <div className={widthStyles}>
      <SearchField label="Search what I remember" onSearch={() => {}} />
    </div>
  );
}

export function Typed() {
  return (
    <div className={widthStyles}>
      <SearchField defaultValue="thursday" label="Search what I remember" onSearch={() => {}} />
    </div>
  );
}
