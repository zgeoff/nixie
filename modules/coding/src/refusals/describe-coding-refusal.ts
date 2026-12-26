import { match } from 'ts-pattern';
import type { CodingRefusal } from './coding-refusal.ts';

export function describeCodingRefusal(refusal: CodingRefusal): string {
  return match(refusal)
    .with({ kind: 'no-service' }, () => 'No coding service is connected.')
    .with({ kind: 'unknown-session' }, () => 'nixie knows no such coding session.')
    .with({ kind: 'not-followed' }, () => 'nixie does not follow this coding session.')
    .with(
      { kind: 'still-starting' },
      () => 'The coding session is still starting, so nothing reached it. Try again once it runs.',
    )
    .with({ kind: 'has-ended' }, () => 'The coding session has ended.')
    .with({ kind: 'already-followed' }, () => 'nixie follows this coding session already.')
    .with(
      { kind: 'still-followed' },
      () => 'nixie still follows this coding session. Stop it first.',
    )
    .with({ kind: 'already-closed' }, () => 'The coding session is closed already.')
    .with(
      { kind: 'unlisted-target' },
      (no) => `nixie may not use the machine ${no.target}. Use one of ${no.targets.join(', ')}.`,
    )
    .exhaustive();
}
