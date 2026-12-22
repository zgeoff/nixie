import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../styled-system/css';
import { ApprovalCard } from './approval-card';
import { collectToastApprovals, isOpenApproval } from './collect-toast-approvals';
import type { ThreadApprovals } from './types';
import { useDismissedApprovals } from './use-dismissed-approvals';

export interface ThreadApprovalToastsProps {
  readonly approvals: ThreadApprovals;
}

// Grow downwards so opening the permission choices never moves one under the pointer.
const toast = css({
  backgroundColor: 'canvas',
  borderRadius: 'md',
  borderWidth: '1px',
  top: 'calc(token(sizes.appBar) + token(spacing.3))',
  boxShadow: 'lg',
  maxHeight: 'min(75dvh, calc(100dvh - token(sizes.appBar) - token(spacing.6)))',
  maxWidth: 'md',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  '& > div > section': { borderTopLeftRadius: '0', borderTopRightRadius: '0' },
  position: 'fixed',
  right: '4',
  width: 'calc(100% - token(spacing.8))',
  zIndex: '5',
});

const toastBar = css({
  alignItems: 'baseline',
  display: 'flex',
  fontSize: 'sm',
  gap: '3',
  justifyContent: 'space-between',
  backgroundColor: 'surface',
  paddingInline: '4',
  '& a': { fontWeight: 'semibold', color: 'link' },
  '& button': { cursor: 'pointer', minHeight: '11' },
});

// Every card stays mounted, so a draft survives while another card shows. The card in front stays
// there while it is open, so a newer proposal never takes it from a user who is answering it.
export function ThreadApprovalToasts(props: ThreadApprovalToastsProps): ReactNode {
  const dismissed = useDismissedApprovals();
  const [shownIDs, setShownIDs] = useState<ReadonlySet<string>>(new Set());
  const [frontID, setFrontID] = useState<string | null>(null);
  const reads = props.approvals.reads;

  const newlyOpen = [...reads.values()].filter(
    (item) => isOpenApproval(item) && !shownIDs.has(item.proposal.proposalID),
  );

  if (newlyOpen.length > 0) {
    setShownIDs(new Set([...shownIDs, ...newlyOpen.map((item) => item.proposal.proposalID)]));
  }

  const cards = collectToastApprovals({
    reads,
    shownIDs,
    dismissedIDs: dismissed.dismissedIDs,
  });

  const kept = cards.find((item) => item.proposal.proposalID === frontID && isOpenApproval(item));
  const front = kept ?? cards[0];

  if (front === undefined) {
    return null;
  }

  if (front.proposal.proposalID !== frontID) {
    setFrontID(front.proposal.proposalID);
  }

  const frontCardID = front.proposal.proposalID;
  const othersCount = cards.length - 1;

  return (
    <aside aria-label="Approval" className={toast}>
      <div className={toastBar}>
        <Link to="/proposals">
          {othersCount === 0 ? 'Approvals' : `Approvals (${String(othersCount)} more)`}
        </Link>
        <button
          onClick={() => {
            dismissed.dismiss(frontCardID);
          }}
          type="button"
        >
          Dismiss
        </button>
      </div>
      {cards.map((item) => (
        <div hidden={item.proposal.proposalID !== frontCardID} key={item.proposal.proposalID}>
          <ApprovalCard
            defer={props.approvals.defer}
            item={item}
            onRefresh={props.approvals.refresh}
          />
        </div>
      ))}
    </aside>
  );
}
