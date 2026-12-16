import { TEMPLATE_PATH_PATTERN } from './constants.ts';

export function collectTemplatePaths(template: string): readonly string[] {
  return [...template.matchAll(TEMPLATE_PATH_PATTERN)].map((match) => (match[1] ?? '').trim());
}
