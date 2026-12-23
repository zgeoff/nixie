import { match } from 'ts-pattern';
import { parseOrNull } from '../act/parse-or-null.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import { parseQuestionPayload } from './parse-question-payload.ts';
import type { QuestionRow, RaisedText } from './types.ts';

export async function readRaisedText(
  ktx: KernelReadTx,
  context: KernelContext,
  row: QuestionRow,
): Promise<RaisedText> {
  const read = await context.log.readPayload(ktx.tx, row.raised_event_id);

  return match(read)
    .returnType<RaisedText>()
    .with({ kind: 'present' }, (present) => {
      const payload = parseOrNull(() =>
        parseQuestionPayload('kernel.question-raised', present.payload),
      );

      return payload === null
        ? { kind: 'unreadable' }
        : {
            kind: 'present',
            reasonJSON: payload.reasonJSON,
            descriptionJSON: payload.descriptionJSON,
          };
    })
    .with({ kind: 'erased' }, () => ({ kind: 'erased' }))
    .with({ kind: 'missing' }, { kind: 'damaged' }, () => ({ kind: 'unreadable' }))
    .exhaustive();
}
