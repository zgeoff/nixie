import type { Effect, SubjectRef } from '@heynixie/kernel';
import { CHANGES_VAULT } from '../constants.ts';
import type { PageView } from '../types.ts';

// What every fill reaches: the page's site, and nobody else. A take-over of the desktop makes it wait,
// because it uses the desktop.
export function buildFillImpact(
  view: Pick<PageView, 'desktop' | 'host'>,
  uses: readonly SubjectRef[],
  effects: readonly Effect[],
) {
  return {
    ...CHANGES_VAULT,
    undoable: false,
    destinations: [{ kind: 'host' as const, id: view.host }],
    contacts: [],
    effects,
    uses: [...uses, view.desktop],
    price: 0,
  };
}
