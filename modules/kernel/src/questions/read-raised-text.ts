import { match } from 'ts-pattern';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { RaisedText } from './decisions/build-question.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import type { QuestionRow } from './types.ts';

export async function readRaisedText(
  ktx: KernelReadTx,
  context: KernelContext,
  row: QuestionRow,
): Promise<RaisedText> {
  const read = await context.log.readPayload(ktx.tx, row.raised_event_id);

  return match(read)
    .returnType<RaisedText>()
    .with({ kind: 'present' }, (present) => {
      const payload = QUESTION_SCHEMAS.raisedPayload.safeParse(present.payload);

      return payload.success
        ? {
            kind: 'present',
            reasonJSON: payload.data.reasonJSON,
            descriptionJSON: payload.data.descriptionJSON,
          }
        : { kind: 'unreadable' };
    })
    .with({ kind: 'erased' }, () => ({ kind: 'erased' }))
    .with({ kind: 'missing' }, { kind: 'damaged' }, () => ({ kind: 'unreadable' }))
    .exhaustive();
}
