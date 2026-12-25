import type { SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinkTargets, LinkType } from '../types.ts';

export interface LinkFacts {
  readonly fromNoteID: string;
  readonly to: SubjectRef;
  readonly type: LinkType;
  readonly reason?: string | undefined;
  readonly linksTo: LinkTargets;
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
  if (link.to.type === NOTE_SUBJECT_TYPE) {
    return true;
  }

  if (link.type === 'part-of') {
    return false;
  }

  const targets =
    link.type === 'supersedes' || link.type === 'disputes'
      ? link.linksTo.memory
      : [...link.linksTo.memory, ...link.linksTo.moment, ...link.linksTo.event];

  return targets.includes(link.to.type);
}
