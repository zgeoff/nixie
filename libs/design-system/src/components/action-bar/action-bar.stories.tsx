import { css } from '@heynixie/styled-system';
import { Pressable } from '../pressable/pressable.tsx';
import { TextAction } from '../text-action/text-action.tsx';
import { ActionBar } from './action-bar.tsx';

const meta = { title: 'Parts / Action bar' };

export default meta;
const widthStyles = css({ width: '[868px]' });

export function Picked() {
  return (
    <div className={widthStyles}>
      <ActionBar note="You can bring back what's put away." title="3 picked">
        <TextAction size="medium">Move</TextAction>
        <Pressable kind="sky" label="Put away" size="medium" />
      </ActionBar>
    </div>
  );
}
