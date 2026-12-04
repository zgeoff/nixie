import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { FillReport } from '@heynixie/wire/computer';
import { fillFailedCodec, fillFailedFieldsSchema } from '../record/fill-failed-codec';
import type { VaultContext } from '../types';

export interface FillFailure {
  readonly tool: string;
  readonly account: string | null;
  readonly origin: string | null;
  readonly outcome: string;
  readonly report: FillReport | null;
  readonly dump: string | null;
}

// Writes the `account.fill_failed` record of a fill that failed. The report's URL and the labels of
// its fields are text that the site chose, so they sit in the record's erasable fields.
export function writeFillFailure(context: VaultContext, failure: FillFailure): Promise<void> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: fillFailedCodec.kind,
        definitions: context.definitions(),
        payload: fillFailedCodec.encode({
          tool: failure.tool,
          account: failure.account,
          origin: failure.origin,
          outcome: failure.outcome,
          report:
            failure.report === null
              ? null
              : {
                  frames: failure.report.frames,
                  fields: failure.report.fields.map((field) => omitLabel(field)),
                  error: failure.report.error,
                },
          dump: failure.dump,
        }),
        erasable: fillFailedFieldsSchema.parse({
          url: failure.report?.url ?? '',
          labels: failure.report?.fields.map((field) => field.label) ?? [],
        }),
      },
    ]);
  });
}

function omitLabel(field: FillReport['fields'][number]) {
  const { label: _label, ...rest } = field;

  return rest;
}
