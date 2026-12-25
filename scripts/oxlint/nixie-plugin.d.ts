import type { LintRule } from './types.ts';

declare const nixiePlugin: {
  readonly rules: Readonly<
    Record<
      | 'no-v1-names'
      | 'no-lib-state'
      | 'choose-in-start'
      | 'open-in-entry'
      | 'assemble-once'
      | 'declared-names',
      LintRule
    >
  >;
};

export default nixiePlugin;
