import type { OxcParserModule } from '@zgeoff/chex/src/test-layout/oxc-parser-module.ts';
import type { LintRule, RuleReport } from '../types.ts';

export interface RuleInput {
  // absolute, because a rule finds the repo root from it
  readonly path: string;

  readonly source: string;
  readonly options?: unknown;
}

// Runs one rule over one file in this process, because oxlint's own rule tester refuses Bun.
export function collectRuleReports(
  parser: OxcParserModule,
  rule: LintRule,
  input: RuleInput,
): RuleReport[] {
  const reports: RuleReport[] = [];

  const visitor = rule.create({
    filename: input.path,
    physicalFilename: input.path,
    options: input.options === undefined ? [] : [input.options],

    // A parse of its own, because a parse that this function held on to would keep its memory over
    // every file a test reads.
    sourceCode: { getAllComments: () => parser.parseSync(input.path, input.source).comments },

    report: (report) => {
      reports.push({
        messageId: report.messageId,
        ...(report.data === undefined ? {} : { data: report.data }),
      });
    },
  });

  const program = parser.parseSync(input.path, input.source).program;
  const start = { line: 1, column: 0 };

  // oxlint gives each node a line and column, and this parser doesn't; a rule that reports on the
  // whole file reads the first statement's
  Object.assign(program.body[0] ?? {}, { loc: { start, end: start } });

  new parser.Visitor(visitor).visit(program);

  return reports;
}
