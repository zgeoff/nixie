import type { OxcParserModule } from '@zgeoff/chex/src/test-layout/oxc-parser-module.ts';

interface NixieReport {
  readonly messageId: string;
  readonly data?: Readonly<Record<string, string>>;
}

interface NixieRuleContext {
  readonly filename: string;
  readonly physicalFilename: string;
  readonly options: readonly unknown[];
  readonly report: (report: NixieReport) => void;
}

interface NixieRule {
  readonly create: (
    context: NixieRuleContext,
  ) => ConstructorParameters<OxcParserModule['Visitor']>[0];
}

declare const nixiePlugin: {
  readonly rules: Readonly<Record<'no-v1-names' | 'no-lib-state' | 'choose-in-start', NixieRule>>;
};

export default nixiePlugin;
