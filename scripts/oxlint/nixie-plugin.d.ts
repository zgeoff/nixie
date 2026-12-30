import type { LintRule } from './types.ts';

declare const nixiePlugin: {
  readonly rules: Readonly<
    Record<
      | 'no-lib-state'
      | 'choose-in-start'
      | 'open-in-entry'
      | 'assemble-once'
      | 'declared-names'
      | 'used-setup'
      | 'keep-forms',
      LintRule
    >
  >;
};

export default nixiePlugin;
