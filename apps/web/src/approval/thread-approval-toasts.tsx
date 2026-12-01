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

const toast = css({
  background: 'bg',
  borderRadius: 'md',
  borderWidth: '1px',
  bottom: '24',
  boxShadow: 'lg',
  maxHeight: '50dvh',
  maxWidth: 'sm',
  overflowY: 'auto',
  padding: '3',
  position: 'fixed',
  right: '4',
  width: 'full',
  zIndex: 'overlay',
});

const toastBar = css({
  alignItems: 'baseline',
  display: 'flex',
  fontSize: 'sm',
  gap: '3',
  justifyContent: 'space-between',
  marginBottom: '2',
});

// The newest card of the thread as a small toast, with the count of the others and a link to the
// approvals page, where a dismissed card stays open.
export function ThreadApprovalToasts(props: ThreadApprovalToastsProps): ReactNode {
  const dismissed = useDismissedApprovals();
  const [shownIDs, setShownIDs] = useState<ReadonlySet<string>>(new Set());
  const reads = props.approvals.reads;

  const newlyOpen = [...reads.values()].filter(
    (item) => isOpenApproval(item) && !shownIDs.has(item.proposal.proposalID),
  );

  if (newlyOpen.length > 0) {
    setShownIDs(new Set([...shownIDs, ...newlyOpen.map((item) => item.proposal.proposalID)]));
  }

  const [newest, ...others] = collectToastApprovals({
    reads,
    shownIDs,
    dismissedIDs: dismissed.dismissedIDs,
  });

  if (newest === undefined) {
    return null;
  }

  return (
    <aside aria-label="Approval" className={toast}>
      <div className={toastBar}>
        <Link to="/proposals">
          {others.length === 0 ? 'Approvals' : `Approvals (${String(others.length)} more)`}
        </Link>
        <button
          onClick={() => {
            dismissed.dismiss(newest.proposal.proposalID);
          }}
          type="button"
        >
          Dismiss
        </button>
      </div>
      <ApprovalCard
        defer={props.approvals.defer}
        item={newest}
        key={newest.proposal.proposalID}
        onRefresh={props.approvals.refresh}
      />
    </aside>
  );
}
