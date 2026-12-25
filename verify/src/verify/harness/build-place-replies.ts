import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedReply } from './types.ts';

type PlaceScript = Pick<
  z.output<typeof controlRoutes.addReply.input>,
  'placeProposal' | 'contactProposal' | 'blockPlace' | 'removePlace'
>;

// The calls on the list of places that a scripted reply asks for, in the order they run.
export function buildPlaceReplies(script: PlaceScript): ScriptedReply[] {
  return [
    ...(script.placeProposal === undefined
      ? []
      : [{ toolUse: { name: 'places_propose', input: { places: script.placeProposal } } }]),
    ...(script.contactProposal === undefined
      ? []
      : [{ toolUse: { name: 'places_propose_contact', input: script.contactProposal } }]),
    ...(script.blockPlace === undefined
      ? []
      : [{ toolUse: { name: 'places_block', input: { place: script.blockPlace } } }]),
    ...(script.removePlace === undefined
      ? []
      : [{ toolUse: { name: 'places_remove', input: { placeID: script.removePlace } } }]),
  ];
}
