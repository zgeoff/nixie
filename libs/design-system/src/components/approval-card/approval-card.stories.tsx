import type { ApprovalCardProps } from './approval-card.tsx';
import { ApprovalCard } from './approval-card.tsx';

const meta = { title: 'Parts / Approval card' };

export default meta;

export function Rest() {
  return (
    <ShownCard
      reason="It spends money, so I need your yes."
      title="Pay the tiler's deposit, $180"
    />
  );
}

export function LongWords() {
  return (
    <ShownCard
      reason="It spends money from the house account, and the tiler keeps the deposit if you cancel on the day."
      title="Pay the tiler's deposit of $180 to hold Thursday morning"
    />
  );
}

interface ShownCardProps {
  readonly reason: ApprovalCardProps['reason'];
  readonly title: ApprovalCardProps['title'];
}

function ShownCard(props: ShownCardProps) {
  return (
    <ApprovalCard
      onAlwaysAllow={() => {}}
      onApprove={() => {}}
      onDecline={() => {}}
      onDefer={() => {}}
      onEdit={() => {}}
      reason={props.reason}
      title={props.title}
    />
  );
}
