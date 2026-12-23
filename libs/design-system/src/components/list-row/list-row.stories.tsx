import { css } from '@heynixie/styled-system';
import { ListRow } from './list-row.tsx';

const meta = { title: 'Parts / List row' };

export default meta;
const widthStyles = css({ width: '[270px]' });

export function Rows() {
  return (
    <div className={widthStyles}>
      <ListRow detail="31" label="Garden" />
      <ListRow detail="yesterday" label="The hedge wants cutting before the birds come back" />
      <ListRow icon="download" label="Save a copy" />
    </div>
  );
}
