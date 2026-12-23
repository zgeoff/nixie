import { css } from '@heynixie/styled-system';
import type { ApprovalBarProps } from './approval-bar.tsx';
import { ApprovalBar } from './approval-bar.tsx';

const meta = { title: 'Parts / Approval bar' };

export default meta;

// the bar grows upward, so it sits at the bottom of its room
const roomStyles = css({
  display: 'flex',
  flexDirection: 'column',
  height: '[260px]',
  justifyContent: 'flex-end',
});

export function Closed() {
  return <ShownBar title="Hold a locker at the pool, Thursday" />;
}

export function LongWords() {
  return <ShownBar title="Hold a locker at the pool on Canning Street for Thursday after work" />;
}

interface ShownBarProps {
  readonly title: ApprovalBarProps['title'];
}

// press More to see it open
function ShownBar(props: ShownBarProps) {
  return (
    <div className={roomStyles}>
      <ApprovalBar
        job="For the bathroom job"
        onAlwaysAllow={() => {}}
        onApprove={() => {}}
        onDecline={() => {}}
        onDefer={() => {}}
        onEdit={() => {}}
        reason="It books a locker in your name, so I need your yes."
        title={props.title}
      />
    </div>
  );
}
