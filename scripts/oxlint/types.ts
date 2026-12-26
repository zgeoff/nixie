import type { OxcParserModule } from '@zgeoff/chex/src/test-layout/oxc-parser-module.ts';

export interface RuleReport {
  readonly messageId: string;
  readonly data?: Readonly<Record<string, string>>;
}

interface RuleContext {
  readonly filename: string;
  readonly physicalFilename: string;
  readonly options: readonly unknown[];

  readonly sourceCode: {
    readonly getAllComments: () => readonly { readonly value: string }[];
  };

  readonly report: (report: RuleReport) => void;
}

export interface LintRule {
  readonly create: (context: RuleContext) => ConstructorParameters<OxcParserModule['Visitor']>[0];
}
