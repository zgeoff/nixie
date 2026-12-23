import { css } from '@heynixie/styled-system';
import { TextAction } from './text-action.tsx';

const meta = { title: 'Parts / Text action' };

export default meta;
const rowStyles = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '24' });

export function Sizes() {
  return (
    <div className={rowStyles}>
      <TextAction size="medium">More</TextAction>
      <TextAction size="quiet">Decline</TextAction>
      <TextAction size="note">See all</TextAction>
    </div>
  );
}

export function States() {
  return (
    <div className={rowStyles}>
      <TextAction data-hover size="quiet">
        Hover
      </TextAction>
      <TextAction data-focus-visible size="quiet">
        Focus
      </TextAction>
      <TextAction disabled size="quiet">
        Disabled
      </TextAction>
    </div>
  );
}
