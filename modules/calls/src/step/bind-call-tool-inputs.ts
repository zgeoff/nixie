import type { LiveToolResults } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { z } from 'zod';
import type { CallStep } from './types.ts';

const inputObject = z.record(z.string(), z.json());

// Give speech the ordinary tool schema and replace a transient draft before the action keeps it.
export function bindCallToolInputs(
  step: CallStep,
  inputs: NonNullable<LiveToolResults['inputs']>,
): CallStep {
  const withSchema = (listing: Listing): Listing => {
    const live = inputs.get(listing.operation);

    return live === undefined ? listing : { ...listing, input: live.schema };
  };

  return {
    ...step,
    capability: {
      ...step.capability,
      listOffered: async (wired) => {
        const listings = await step.capability.listOffered(wired);

        return listings.map((listing) => withSchema(listing));
      },
      findListing: (name) => {
        const listing = step.capability.findListing(name);

        return listing === null ? null : withSchema(listing);
      },
    },
    act: async (key, operation, value, options) => {
      const live = inputs.get(operation);

      if (live === undefined) {
        return step.act(key, operation, value, options);
      }

      const input = inputObject.safeParse(value);

      const staged = input.success
        ? await step.commit((tx) =>
            Promise.resolve(
              live.keep(input.data, {
                id: tx.newID(),
                actorID: step.origin.actor.id,
                threadID: step.thread.id,
              }),
            ),
          )
        : null;

      return staged === null
        ? {
            kind: 'invalid',
            issues: [{ path: [], message: 'Check the preview input and ask again.' }],
          }
        : step.act(key, operation, staged, options);
    },
  };
}
