import { isPatternMatch } from '@heynixie/rules';
import { isRecord } from '@zgeoff/std';
import { FORMER_ACCOUNTS } from './former-accounts.ts';

const moved = [
  ...FORMER_ACCOUNTS.flatMap((account) => [
    `${account.feature}.connect`,
    `${account.feature}.disconnect`,
  ]),
  'images.catalogues',
  'models.allow',
  'models.revoke',
  'models.replace',
  'models.catalogues',
  'calls.allow',
];

export function isAccountProposal(operation: string, input: unknown): boolean {
  if (!isRecord(input)) {
    return true;
  }

  if (operation.startsWith('agents.')) {
    const tools: unknown = input['tools'];

    return (
      Array.isArray(tools) &&
      tools.some((tool) => moved.some((effect) => effect.replace('.', '_') === tool))
    );
  }

  const rules: unknown = input['rules'];

  return Array.isArray(rules)
    ? rules.some((body) => hasChangedEffect(body))
    : hasChangedEffect(input['body']);
}

function hasChangedEffect(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  const effects: unknown = value['effects'];

  return (
    !Array.isArray(effects) ||
    effects.some(
      (pattern) =>
        typeof pattern === 'string' && moved.some((effect) => isPatternMatch(pattern, effect)),
    )
  );
}
