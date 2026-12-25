import type { SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinkType } from '../types.ts';

export interface LinkFacts {
  readonly fromNoteID: string;
  readonly to: SubjectRef;
  readonly type: LinkType;
  readonly reason?: string | undefined;

  // what supersedes and disputes may point at beside a note
  readonly mayBeDisputed: readonly string[];
}

export type LinkRefusalKind = 'self-link' | 'wrong-target' | 'reason-required';

// The refusals that need no look at the store, in their order.
export function pickLinkRefusal(link: LinkFacts): { readonly kind: LinkRefusalKind } | null {
  if (link.to.type === NOTE_SUBJECT_TYPE && link.to.id === link.fromNoteID) {
    return { kind: 'self-link' };
  }

  if (!isTargetAllowed(link)) {
    return { kind: 'wrong-target' };
  }

  return link.type === 'related' && link.reason === undefined ? { kind: 'reason-required' } : null;
}

function isTargetAllowed(link: LinkFacts): boolean {
  if (link.type === 'cites' || link.type === 'related' || link.to.type === NOTE_SUBJECT_TYPE) {
    return true;
  }

  return link.type !== 'part-of' && link.mayBeDisputed.includes(link.to.type);
}
