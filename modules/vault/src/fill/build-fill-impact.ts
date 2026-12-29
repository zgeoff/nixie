import type { Effect, SubjectRef } from '@heynixie/kernel';
import { CHANGES_VAULT } from '../constants.ts';
import type { PageView } from '../types.ts';

export function buildFillImpact(
  view: Pick<PageView, 'desktop' | 'host'> | null,
  uses: readonly SubjectRef[],
  effects: readonly Effect[],
  submitOrigin: string | null = null,
) {
  const host = submitOrigin === null ? undefined : URL.parse(submitOrigin)?.hostname;
  const hosts = view === null ? [] : [...new Set([view.host, host ?? view.host])];

  return {
    ...CHANGES_VAULT,
    undoable: false,
    destinations: hosts.map((id) => ({ kind: 'host' as const, id })),
    contacts: [],
    effects,
    uses: view === null ? uses : [...uses, view.desktop],
    price: 0,
  };
}
