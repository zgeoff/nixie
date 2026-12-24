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
  const parsed = parser.parseSync(input.path, input.source);

  const visitor = rule.create({
    filename: input.path,
    physicalFilename: input.path,
    options: input.options === undefined ? [] : [input.options],
    sourceCode: { getAllComments: () => parsed.comments },
    report: (report) => {
      reports.push({
        messageId: report.messageId,
        ...(report.data === undefined ? {} : { data: report.data }),
      });
    },
  });

  const start = { line: 1, column: 0 };

  // oxlint gives each node a line and column, and this parser doesn't; a rule that reports on the
  // whole file reads the first statement's
  Object.assign(parsed.program.body[0] ?? {}, { loc: { start, end: start } });

  new parser.Visitor(visitor).visit(parsed.program);

  return reports;
}
