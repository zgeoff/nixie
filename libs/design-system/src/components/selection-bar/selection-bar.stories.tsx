import { css } from '@heynixie/styled-system';
import { Pressable } from '../pressable/pressable.tsx';
import { TextAction } from '../text-action/text-action.tsx';
import { SelectionBar } from './selection-bar.tsx';

const meta = { title: 'Parts / Selection bar' };

export default meta;
const widthStyles = css({ width: '[868px]' });

export function Picked() {
  return (
    <div className={widthStyles}>
      <SelectionBar note="You can bring back what's put away." title="3 picked">
        <TextAction size="medium">Move</TextAction>
        <Pressable kind="sky" label="Put away" size="medium" />
      </SelectionBar>
    </div>
  );
}
