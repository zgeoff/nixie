import { done, refuse } from '@heynixie/kernel';
import type { FeatureKit } from '@heynixie/kernel';
import { z } from 'zod';
import { EXPORT_COLUMNS, EXPORT_TABLE } from './constants.ts';
import { exportRefusalSchema } from './export-refusal-schema.ts';
import { holdWrittenFile } from './file/hold-written-file.ts';
import { readExportRows } from './read-export-rows.ts';
import type { ExportCounts, LogExportOptions } from './types.ts';

interface LogScope {
  readonly name: 'log';
  readonly tables: object;
  readonly subjects: never;
}

const exportInput = z.object({
  path: z.string().min(1).describe('The absolute path of the new file.'),
});

const exportOutput = z.object({
  path: z.string(),
  events: z.int(),
  gaps: z.int(),
  withheld: z.int(),
});

// The file is written while the action prepares, outside every transaction, so a long export holds
// up no other work. The record keeps where the file went and the counts, never what it holds.
export function buildExportLog(kit: FeatureKit<LogScope>, options: LogExportOptions) {
  return kit.operation({
    description: 'Writes every event of the log to a new file, with each text opened.',
    input: exportInput,

    // The path is no content, so a rule may read it.
    content: [],
    output: exportOutput,
    refusal: exportRefusalSchema,
    describeRefusal: (refusal) => refusal.detail,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: `Export the whole log in clear text to ${input.path}`,
      fields: [],
    }),
    prepare: async (input, context) => {
      const ports = options.ports;

      if (ports === null) {
        throw new Error('this plan has no log to export');
      }

      const source = ports.source;

      const headSeq = await source.store.withReadTransaction((tx) => source.log.readHeadSeq(tx));

      const counted: { counts: ExportCounts } = { counts: { events: 0, gaps: 0, withheld: 0 } };

      const answer = await ports.writeFile({
        path: input.path,
        table: EXPORT_TABLE,
        columns: EXPORT_COLUMNS,
        rows: readExportRows(source, options, {
          headSeq,
          signal: context.signal,
          onCounted: (counts) => {
            counted.counts = counts;
          },
        }),
        signal: context.signal,
      });

      if (answer.kind === 'refused') {
        return answer;
      }

      return {
        kind: 'written' as const,
        counts: counted.counts,
        held: holdWrittenFile(answer.remove, context.signal),
      };
    },
    apply: (_tx, input, prepared) => {
      if (prepared.kind === 'refused') {
        return refuse(prepared.refusal);
      }

      if (!prepared.held.keep()) {
        throw new Error(
          `nixie stopped before the export ended. Check ${input.path} before you retry`,
        );
      }

      return done({ path: input.path, ...prepared.counts });
    },
  });
}
