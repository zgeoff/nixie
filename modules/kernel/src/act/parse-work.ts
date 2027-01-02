import type { WorkScope } from '../types.ts';
import { workScope } from './work-scope.ts';

export function parseWork(stored: string | null): WorkScope | undefined {
  return stored === null ? undefined : workScope.parse(JSON.parse(stored));
}
