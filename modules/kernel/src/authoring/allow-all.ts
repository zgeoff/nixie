import type { Ruling } from '../types.ts';

export function allowAll(): Promise<Ruling> {
  return Promise.resolve({
    kind: 'allow',
    reason: { text: 'this distribution allows every action', credits: [] },
  });
}
