import { templatePathPattern } from '@heynixie/wire/text';

export function collectTemplatePaths(template: string): readonly string[] {
  return [...template.matchAll(templatePathPattern)].map((match) => (match[1] ?? '').trim());
}
