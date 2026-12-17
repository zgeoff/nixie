import type { Description } from '@heynixie/kernel';

export function listTagFields(tags: readonly string[]): Description['fields'] {
  return tags.length === 0 ? [] : [{ label: 'Tags', value: tags.join(', ') }];
}
