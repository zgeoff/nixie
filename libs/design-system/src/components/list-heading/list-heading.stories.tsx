import { css } from '@heynixie/styled-system';
import { TextAction } from '../text-action/text-action.tsx';
import { ListHeading } from './list-heading.tsx';

const meta = { title: 'Parts / List heading' };

export default meta;
const widthStyles = css({ width: '[500px]' });

export function WithAnAction() {
  return (
    <div className={widthStyles}>
      <ListHeading detail="31, newest first" title="Garden">
        <TextAction size="medium">Pick all 31</TextAction>
      </ListHeading>
    </div>
  );
}
