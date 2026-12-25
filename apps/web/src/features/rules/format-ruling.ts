import { match } from 'ts-pattern';

export function formatRuling(ruling: 'allow' | 'ask' | 'deny'): string {
  return match(ruling)
    .with('allow', () => 'Allows')
    .with('ask', () => 'Asks you first')
    .with('deny', () => 'Refuses')
    .exhaustive();
}
