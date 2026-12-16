import invariant from 'tiny-invariant';
import { TEMPLATE_PATH_PATTERN } from './constants.ts';

export function fillTemplate(template: string, values: ReadonlyMap<string, string>): string {
  return template.replaceAll(TEMPLATE_PATH_PATTERN, (_match, inner: string) => {
    const path = inner.trim();
    const value = values.get(path);

    invariant(value !== undefined, `the prompt accepts no path "${path}"`);

    return value;
  });
}
