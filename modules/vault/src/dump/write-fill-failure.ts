import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { scrubJSONObject } from '@heynixie/tools/definition';
import type { FillReport, FillStage, PageDump } from '@heynixie/wire/computer';
import { fillFailedCodec, fillFailedFieldsSchema } from '../record/fill-failed-codec';
import type { VaultContext } from '../types';
import type { DumpSecrets } from './types';
import { writeFillDump } from './write-fill-dump';

export interface FillFailure {
  readonly tool: string;
  readonly account: string | null;
  readonly origin: string | null;
  readonly outcome: string;

  // null for a fill that did not refuse
  readonly stoppedAt: FillStage | null;
  readonly report: FillReport | null;
  readonly dump: PageDump | null;
}

// Writes the `account.fill_failed` record of a fill that failed, then the page dump named by the
// record's sequence. A page can echo a secret anywhere in the report, so the redaction runs over
// the whole record first. A dump that cannot be written never fails the call.
export async function writeFillFailure(
  context: VaultContext,
  failure: FillFailure,
  secrets: DumpSecrets,
): Promise<void> {
  const scrub = await secrets.guard.readScrubber(secrets.extra);

  const payload = scrubJSONObject(
    fillFailedCodec.encode({
      tool: failure.tool,
      account: failure.account,
      origin: failure.origin,
      outcome: failure.outcome,
      stoppedAt: failure.stoppedAt,
      report:
        failure.report === null
          ? null
          : {
              frames: failure.report.frames,
              fields: failure.report.fields.map((field) => omitLabel(field)),
              error: failure.report.error,
            },
      hasDump: failure.dump !== null,
    }),
    scrub,
  );

  const erasable = scrubJSONObject(
    {
      url: failure.report?.url ?? '',
      labels: failure.report?.fields.map((field) => field.label) ?? [],
    },
    scrub,
  );

  const [written] = await withWriteTransaction(context.log.writer, (tx) =>
    writeRecordsInTransaction(tx, context.log, [
      {
        kind: fillFailedCodec.kind,
        definitions: context.definitions(),
        payload,
        erasable: fillFailedFieldsSchema.parse(erasable),
      },
    ]),
  );

  if (written === undefined || failure.dump === null) {
    return;
  }

  await writeFillDump(context, failure.dump, {
    name: String(written.sequence),
    secrets,
  }).catch(() => null);
}

function omitLabel(field: FillReport['fields'][number]) {
  const { label: _label, ...rest } = field;

  return rest;
}
