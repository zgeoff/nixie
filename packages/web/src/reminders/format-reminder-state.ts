import type { ContractOutputs } from '@heynixie/contract';
import { match } from 'ts-pattern';

type ReminderState = ContractOutputs['reminders']['list']['reminders'][number]['state'];

export function formatReminderState(state: ReminderState): string {
  return match(state)
    .with('scheduled', () => 'scheduled')
    .with('waiting', () => 'due, waiting for the conversation')
    .with('failing', () => 'due; the delivery failed and nixie retries it')
    .with('delivered', () => 'delivered')
    .with('cancelled', () => 'cancelled')
    .exhaustive();
}
