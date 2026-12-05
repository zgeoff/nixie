import type { FillRole } from '@heynixie/wire/computer';
import { cardFillRoles } from '@heynixie/wire/computer';
import type { FrameFields, RoleAssignment, RolePick } from './pick-field-roles';
import { toReported } from './pick-field-roles';

export interface CardPickInput {
  readonly url: string;
  readonly topOrigin: string;

  // the origins of the payment frames the card allows, besides the page's own
  readonly frameOrigins: readonly string[];
  readonly frames: readonly FrameFields[];
}

// Gives a card part to the field whose `autocomplete` names it, in a frame and a form of the page's
// origin or a payment frame's. A page can call any field a card number, so a name or label never counts.
export function pickCardRoles(input: CardPickInput): RolePick {
  const allowed = new Set([input.topOrigin, ...input.frameOrigins]);
  const taken = new Set<FillRole>();

  const assignments: RoleAssignment[] = [];
  let isBlocked = false;

  const fields = input.frames.flatMap((frame) =>
    frame.fields.map((field) => {
      const role = toCardRole(field.autocomplete);

      if (role === null || field.tag !== 'input') {
        return toReported(frame, field, null, 'nothing on it names a card part');
      }

      if (!allowed.has(frame.origin)) {
        isBlocked = true;

        return toReported(frame, field, null, 'frame of another origin');
      }

      if (field.formAction !== null && !allowed.has(field.formAction)) {
        isBlocked = true;

        return toReported(frame, field, null, 'form posts to another origin');
      }

      if (!field.isVisible) {
        return toReported(frame, field, null, 'not visible');
      }

      if (field.isDisabled) {
        return toReported(frame, field, null, 'disabled');
      }

      if (taken.has(role)) {
        return toReported(frame, field, null, 'another field took the role');
      }

      taken.add(role);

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

  return {
    report: {
      url: input.url,
      frames: input.frames.map((frame) => ({
        origin: frame.origin,
        isAllowed: allowed.has(frame.origin),
      })),
      fields,
      error: null,
    },
    assignments,
    isBlocked,
  };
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
