import { match } from 'ts-pattern';
import type { ForgetRefusal } from '../../types.ts';

export function describeForgetRefusal(refusal: ForgetRefusal): string {
  const type = refusal.subject.type;
  const id = refusal.subject.id;

  return match(refusal)
    .with({ code: 'unknown-subject' }, () => `nixie knows no ${type} ${id}, so it can't forget it.`)
    .with(
      { code: 'kept-by-nixie' },
      () =>
        `nixie can't forget ${type} ${id}, because it is one of nixie's own records. Forget the action it belongs to.`,
    )
    .with(
      { code: 'never-forgotten' },
      (ended) =>
        `nixie can't forget ${type} ${id}, because it must be ended. The ${ended.endedBy} feature ends it.`,
    )
    .exhaustive();
}
