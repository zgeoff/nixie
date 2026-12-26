import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { runRead } from '../../system/act/run-read.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ShownPurchase } from './types.ts';

export interface PurchaseAllowanceProps extends Pick<ShownPurchase, 'allowedBy'> {
  // the payment, or null when nixie says nothing more of it
  readonly actionID: string | null;
}

// What let a purchase through, in a few words.
export function PurchaseAllowance(props: PurchaseAllowanceProps): ReactNode {
  if (props.allowedBy === 'approval') {
    return 'you approved it';
  }

  return props.actionID === null ? (
    'allowed by a rule'
  ) : (
    <AllowingRules actionID={props.actionID} />
  );
}

interface AllowingRulesProps {
  readonly actionID: string;
}

function AllowingRules(props: AllowingRulesProps): ReactNode {
  const nixie = useNixieClient();

  // The rulings of a payment that ended never change, so this key stays out of the live reads, which
  // read the activity again on every event.
  const activity = useQuery({
    queryKey: ['purchase-ruling', props.actionID],
    queryFn: () => runRead(nixie, 'kernel.activity', { actionID: props.actionID }),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const ruling = activity.data?.records[0]?.rulings.at(-1)?.ruling;
  const rules = useSubjectNames(ruling?.reason.credits.map((credit) => credit.item) ?? []);

  return rules.length === 0 ? 'allowed by a rule' : `allowed by ${rules.join(' and ')}`;
}
