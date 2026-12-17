import type { ConversionReport, FeatureImporter, Refusal, V1Source } from '../extension/types.ts';
import type { GivenAccount } from './collect-unaccounted-rows.ts';
import { refuse } from './refuse.ts';
import type { Refused, StagedTarget } from './types.ts';

export interface Converted {
  readonly kind: 'converted';
  readonly reports: Readonly<Record<string, Omit<ConversionReport, 'refusals' | 'accounted'>>>;

  // The rows each conversion settled, by claimed table.
  readonly accounts: readonly GivenAccount[];
}

// Runs each importer's conversion of v1 definitions in one conversion window, in importer order.
// A refusal from the window or from any importer refuses the whole import.
export async function convertDefinitions(
  staged: StagedTarget,
  importers: readonly FeatureImporter[],
  source: V1Source,
): Promise<Converted | Refused> {
  const converting = importers.flatMap((importer) =>
    importer.convert === undefined ? [] : [{ name: importer.name, convert: importer.convert }],
  );

  if (converting.length === 0) {
    return { kind: 'converted', reports: {}, accounts: [] };
  }

  const outcome = await staged.convert(async (session) => {
    const reports: [string, ConversionReport][] = [];

    for (const converter of converting) {
      const report = await converter.convert(source, session);

      reports.push([converter.name, report]);
    }

    return reports;
  });

  if (outcome.kind === 'refused') {
    return refuse([{ code: 'staging-failed', detail: `the conversion window: ${outcome.detail}` }]);
  }

  const refusals: Refusal[] = outcome.value.flatMap(([name, report]) =>
    (report.refusals ?? []).map((refusal) => ({
      code: refusal.code,
      detail: `${name}: ${refusal.detail}`,
    })),
  );

  if (refusals.length > 0) {
    return refuse(refusals);
  }

  return {
    kind: 'converted',
    accounts: outcome.value.flatMap(([name, report]) =>
      Object.entries(report.accounted ?? {}).map(([table, account]) => ({
        importer: name,
        table,
        account,
      })),
    ),
    reports: Object.fromEntries(
      outcome.value.map(([name, report]) => [
        name,
        {
          applied: report.applied,
          pending: report.pending,
          unrepresentable: report.unrepresentable,
        },
      ]),
    ),
  };
}
