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
        `nixie can't forget ${type} ${id}. Forgetting the action closes its pending work, but the question and any send keep their own records.`,
    )
    .with({ code: 'never-forgotten' }, (ended) =>
      type === 'kernel.action'
        ? `Install the ${ended.endedBy} feature again, then retry forgetting ${type} ${id}.`
        : `Use the ${ended.endedBy} feature to remove ${type} ${id}. If you left it out, install it again first.`,
    )
    .exhaustive();
}
