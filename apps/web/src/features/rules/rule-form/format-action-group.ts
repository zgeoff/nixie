// The heading groups related effects. Only the individual selections go into the rule.
export function formatActionGroup(effect: string): string {
  const separator = effect.indexOf('.');

  return separator > 0 ? effect.slice(0, separator) : 'Other';
}
