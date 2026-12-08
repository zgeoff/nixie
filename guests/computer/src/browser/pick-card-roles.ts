import type { FillRole } from '@heynixie/wire/computer';
import { cardFillRoles } from '@heynixie/wire/computer';
import type { FrameFields, RawField, RoleAssignment, RolePick } from './pick-field-roles';
import { toReported } from './pick-field-roles';

export interface CardPickInput {
  readonly url: string;
  readonly topOrigin: string;
  readonly frames: readonly FrameFields[];
}

export interface CardPick extends RolePick {
  // why the fill refuses before it types anything, or null when it may go on
  readonly refusal: 'no_field' | 'cross_origin_submit' | null;

  // the origin of each frame that holds a picked card field
  readonly origins: readonly string[];
}

// Gives a card part to the field whose `autocomplete` names it, in the top frame or in a frame whose
// parent is the top frame. A hidden decoy counts for nothing. Two fields that count for one part, a
// field in a deeper frame and a frame that is not HTTPS each refuse the whole fill.
export function pickCardRoles(input: CardPickInput): CardPick {
  const taken = new Set<FillRole>();

  const assignments: RoleAssignment[] = [];

  const origins = new Set<string>();

  let refusal: CardPick['refusal'] = isHTTPS(input.topOrigin) ? null : 'no_field';

  const fields = input.frames.flatMap((frame) =>
    frame.fields.map((field) => {
      const role = toCardRole(field.autocomplete);

      if (role === null || field.tag !== 'input') {
        return toReported(frame, field, null, 'nothing on it names a card part');
      }

      const hidden = pickHiddenReason(field);

      if (hidden !== null) {
        return toReported(frame, field, null, hidden);
      }

      if (!isAllowedFrame(frame) || !isHTTPS(frame.origin)) {
        refusal ??= 'no_field';

        return toReported(
          frame,
          field,
          null,
          'frame is not the page or a frame it embeds directly',
        );
      }

      if (
        field.formAction !== null &&
        field.formAction !== input.topOrigin &&
        field.formAction !== frame.origin
      ) {
        refusal = 'cross_origin_submit';

        return toReported(frame, field, null, 'form posts to another origin');
      }

      if (taken.has(role)) {
        refusal ??= 'no_field';

        return toReported(frame, field, null, 'another field took the role');
      }

      taken.add(role);
      origins.add(frame.origin);

      assignments.push({
        frameIndex: frame.frameIndex,
        ordinal: field.ordinal,
        role,
        tag: field.tag,
        type: field.type,
        name: field.name,
        id: field.id,
      });

      return toReported(frame, field, role, null);
    }),
  );

  if (refusal === null && !isCardComplete(assignments)) {
    refusal = 'no_field';
  }

  return {
    report: {
      url: input.url,
      frames: input.frames.map((frame) => ({
        origin: frame.origin,
        isAllowed: isAllowedFrame(frame) && isHTTPS(frame.origin),
      })),
      fields,
      error: null,
    },
    assignments,
    isBlocked: refusal !== null,
    refusal,
    origins: [...origins],
  };
}

function isHTTPS(origin: string): boolean {
  return origin.startsWith('https://');
}

const cardAutocomplete: Readonly<Record<string, FillRole>> = {
  'cc-number': 'card_number',
  'cc-exp': 'card_expiry',
  'cc-csc': 'card_code',
};

function toCardRole(autocomplete: string | null): FillRole | null {
  const tokens = (autocomplete ?? '').toLowerCase().split(/\s+/u);

  for (const token of tokens) {
    const role = cardAutocomplete[token];

    if (role !== undefined) {
      return role;
    }
  }

  return null;
}

// Why a field is hidden from a person, or null when a person could use it. Payment providers put
// hidden inputs in their card frames whose `autocomplete` names card parts.
function pickHiddenReason(field: RawField): string | null {
  if (!field.isVisible) {
    return 'not visible';
  }

  if (field.isAriaHidden) {
    return 'hidden from assistive technology';
  }

  if (field.tabIndex === -1) {
    return 'out of the tab order';
  }

  return field.isDisabled ? 'disabled' : null;
}

// The top frame, or a frame whose parent is the top frame
function isAllowedFrame(frame: FrameFields): boolean {
  return frame.parentFrameIndex === null || frame.parentFrameIndex === 0;
}

// the `autocomplete` token that a field must still carry for a card part, or null for a role that is
// no card part
export function toCardToken(role: FillRole): string | null {
  const found = Object.entries(cardAutocomplete).find(([, own]) => own === role);

  return found === undefined ? null : found[0];
}

// whether every card part is assigned, which a card fill needs before it types anything
export function isCardComplete(assignments: readonly RoleAssignment[]): boolean {
  return cardFillRoles.every((role) => assignments.some((assignment) => assignment.role === role));
}
