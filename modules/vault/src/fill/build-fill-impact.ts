import type { Effect, SubjectRef } from '@heynixie/kernel';
import { CHANGES_VAULT } from '../constants.ts';
import type { PageView } from '../types.ts';

// What every fill reaches: the page's site, and nobody else. A take-over of the desktop makes it wait,
// because it uses the desktop. With no page it reaches nothing: the rules judge a fill that waited once
// more before it types, and one whose page or entry went since then types nothing.
export function buildFillImpact(
  view: Pick<PageView, 'desktop' | 'host'> | null,
  uses: readonly SubjectRef[],
  effects: readonly Effect[],
) {
  return {
    ...CHANGES_VAULT,
    undoable: false,
    destinations: view === null ? [] : [{ kind: 'host' as const, id: view.host }],
    contacts: [],
    effects,
    uses: view === null ? uses : [...uses, view.desktop],
    price: 0,
  };
}
