// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { isMockPasskeyWindowOpen } from './is-mock-passkey-window-open';
import { mockImplementer } from './mock-implementer';
import { parseMockPlace } from './parse-mock-place';
import { requireMockSession } from './require-mock-session';
import { store } from './store';

const places = mockImplementer.places;

export const mockPlaceProcedures = {
  list: places.list.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    return { places: store.places.all() };
  }),

  add: places.add.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;
    const parsed = parseMockPlace(input.place);

    if (parsed === null) {
      throw options.errors.INVALID_PLACE();
    }

    if (parsed.kind === 'mail_domain' && input.trust === 'act') {
      throw options.errors.KEY_REFUSED({ data: { fault: 'trust_not_allowed' } });
    }

    if (store.places.findFirst((query) => query.where({ key: parsed.key })) !== undefined) {
      throw options.errors.KEY_REFUSED({ data: { fault: 'key_held' } });
    }

    await checkMockPasskey(
      isPasskeyNeeded(null, input.trust, parsed.subdomains),
      input.place,
      input.passkey,
      options.errors,
    );

    const created = await store.places.create({
      ...parsed,
      name: input.name ?? null,
      trust: input.trust,
    });

    return { placeID: created.placeID };
  }),

  change: places.change.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;
    const place = store.places.findFirst((query) => query.where({ placeID: input.placeID }));

    if (place === undefined) {
      throw options.errors.NOT_FOUND();
    }

    if (place.trust === 'self') {
      throw options.errors.NOT_ALLOWED({ data: { reason: 'self_entry' } });
    }

    const trust = input.trust ?? place.trust;

    await checkMockPasskey(
      isPasskeyNeeded(place.trust, trust, false) && trust !== place.trust,
      input.placeID,
      input.passkey,
      options.errors,
    );

    await store.places.update(place, {
      data: (draft) => {
        draft.trust = trust;

        if (input.name !== undefined) {
          draft.name = input.name;
        }
      },
    });

    return { placeID: input.placeID };
  }),

  remove: places.remove.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;
    const place = store.places.findFirst((query) => query.where({ placeID: input.placeID }));

    if (place === undefined) {
      throw options.errors.NOT_FOUND();
    }

    if (place.trust === 'self') {
      throw options.errors.NOT_ALLOWED({ data: { reason: 'self_entry' } });
    }

    await checkMockPasskey(place.trust === 'blocked', input.placeID, input.passkey, options.errors);

    store.places.delete((query) => query.where({ placeID: input.placeID }));

    return { placeID: input.placeID };
  }),
};

interface PasskeyErrors {
  readonly NO_PASSKEY: () => Error;
  readonly PASSKEY_REQUIRED: () => Error;
}

async function checkMockPasskey(
  isNeeded: boolean,
  target: string,
  passkey: { readonly id: string } | undefined,
  errors: PasskeyErrors,
): Promise<void> {
  if (!isNeeded) {
    return;
  }

  if (store.passkeyRows.findFirst((query) => query.where({ revokedAt: null })) === undefined) {
    throw errors.NO_PASSKEY();
  }

  if (passkey === undefined) {
    if (isMockPasskeyWindowOpen('place')) {
      return;
    }

    throw errors.PASSKEY_REQUIRED();
  }

  await store.passkeyChecks.create({
    challenge: 'place',
    choice: 'approve',
    credentialID: passkey.id,
    proposalID: `place:${target}`,
  });
}

type Trust = 'blocked' | 'known' | 'read' | 'act' | 'self';

const ranks: Readonly<Record<Trust, number>> = { blocked: 0, known: 1, read: 2, act: 3, self: 4 };

// A raise to act, an unblock and a key that covers subdomains take the passkey check. A block, a
// lower level and a rename never do.
function isPasskeyNeeded(from: Trust | null, to: Trust, hasSubdomains: boolean): boolean {
  if (from === null) {
    return to === 'act' || (hasSubdomains && to !== 'blocked');
  }

  return from === 'blocked' || (to === 'act' && ranks[to] > ranks[from]);
}
