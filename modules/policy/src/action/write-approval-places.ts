import type { JSONObject } from '@heynixie/log/records';
import type { ProposalAnswerInput, ProposalRefusal } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { buildCardPlaceOffer } from '../place/build-card-place-offer';
import { parseProposedPlaces } from '../place/parse-proposed-places';
import type { PlaceContext, PlaceLevelResult } from '../place/place-context';

export interface ApprovedCallFacts {
  readonly tool: string;
  readonly input: JSONObject;
  readonly destinations: readonly string[];
}

// Writes the places an approval marks beside its action: the place that a Mark known answer names,
// or the ticked places of an approved place.propose. A refusal writes nothing. Marking a place
// known needs no passkey, because it widens nothing past what the rules say about @known.
export async function writeApprovalPlaces(
  readPlaces: (() => PlaceContext | null) | undefined,
  tx: Transaction<unknown>,
  call: ApprovedCallFacts,
  answer: ProposalAnswerInput,
): Promise<ProposalRefusal | null> {
  const places = readPlaces?.() ?? null;

  if (answer.markKnown !== undefined) {
    const offer = buildCardPlaceOffer(call.destinations);

    if (offer === null) {
      return { error: 'NOT_ALLOWED', reason: 'no_place_offer' };
    }

    if (places === null) {
      return { error: 'NOT_ALLOWED', reason: 'places_unavailable' };
    }

    const marked = await places.writeLevel(tx, {
      key: offer.key,
      level: 'known',
      addedBy: 'card',
      isUnblocking: false,
      isLowering: false,
    });

    return toRefusal(marked);
  }

  if (call.tool !== 'place.propose') {
    return null;
  }

  const proposed = parseProposedPlaces(call.input);

  if (proposed.status === 'refused') {
    return { error: 'NOT_ALLOWED', reason: 'places_refused' };
  }

  const ticked = answer.tickedPlaces;

  const lines = proposed.places.filter(
    (_place, index) => ticked === undefined || ticked.includes(index),
  );

  if (lines.length > 0 && places === null) {
    return { error: 'NOT_ALLOWED', reason: 'places_unavailable' };
  }

  for (const line of lines) {
    invariant(places, 'a ticked place needs the directory');

    // an approval of a proposal takes the passkey check, so it may lift a block, and a block it
    // approves may lower a place that is known now
    await places.writeLevel(tx, {
      key: line.key,
      level: line.trust,
      addedBy: 'proposal',
      isUnblocking: true,
      isLowering: line.trust === 'blocked',
    });
  }

  return null;
}

function toRefusal(written: PlaceLevelResult): ProposalRefusal | null {
  if (written.status === 'blocked') {
    return { error: 'NOT_ALLOWED', reason: 'place_blocked' };
  }

  return written.status === 'refused'
    ? { error: 'NOT_ALLOWED', reason: `place_${written.fault}` }
    : null;
}
