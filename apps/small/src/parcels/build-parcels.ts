import {
  SendRefusedError,
  defineFeature,
  done,
  field,
  parseContact,
  refuse,
} from '@heynixie/kernel';
import type { Impact, ProbeResult, ReadTx } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { z } from 'zod';

interface ParcelsScope {
  readonly name: 'parcels';
  readonly tables: object;
  readonly subjects: never;
}

const PAGE_CHARS = 20_000;
const REDIRECTS_PATH = '/redirects';

// It goes into the path of the carrier's page, so it holds nothing that could lead to another one.
const parcelSchema = z
  .string()
  .regex(/^[A-Z0-9]{4,40}$/u, 'use the capitals and digits of the tracking number')
  .describe('The tracking number, such as GD48213.');

// The place that the rules judge and the key is bound to, in the one form that nixie compares.
const carrierSchema = z
  .string()
  .transform((text, ctx) => {
    const parsed = parseContact(text);

    if (parsed.kind === 'invalid') {
      ctx.addIssue({ code: 'custom', message: parsed.reason });

      return z.NEVER;
    }

    return parsed.place.origin;
  })
  .describe('The address of the carrier, such as https://carrier.example.');

const noCarrier = z.object({ kind: z.literal('no-carrier') });
const bookingSchema = z.object({ booking: field.outsideText() });

const redirectIntent = z.object({
  carrier: z.string(),
  keyRef: z.string(),
  parcel: z.string(),
  to: z.string(),
});

// One carrier, whose page says where a parcel is, and who takes a parcel elsewhere for whoever holds
// your key.
export function buildParcels() {
  const kit = defineFeature<object>()({
    name: 'parcels',
    subjects: {},
    migrations: [],
    uses: { keys: secrets.use({ type: 'key' }) },
  });

  const keys = kit.uses.keys;

  const readCarrier = async (tx: ReadTx<ParcelsScope>) => {
    const listed = await keys.list(tx);

    const [kept] = listed.kept;
    const sites = kept?.sites;
    const origin = sites && 'origins' in sites ? sites.origins[0] : undefined;

    return kept === undefined || origin === undefined ? null : { origin, keyRef: kept.ref };
  };

  const checkCarrier = async (_input: unknown, tx: ReadTx<ParcelsScope>) => {
    const carrier = await readCarrier(tx);

    return carrier === null ? refuse({ kind: 'no-carrier' as const }) : undefined;
  };

  const readImpact = async (
    tx: ReadTx<ParcelsScope>,
    kind: Pick<Impact, 'changesData' | 'undoable'>,
  ) => {
    const carrier = await readCarrier(tx);

    return {
      ...kind,
      destinations: [],
      widensAccess: false,
      contacts: carrier === null ? [] : [carrier.origin],
      uses: [],
      price: 0,
    };
  };

  const connect = kit.operation({
    description:
      'Keeps the address of your carrier and your key there, in place of an earlier one.',
    input: z.strictObject({
      carrier: carrierSchema,
      key: z.string().trim().min(8).describe('The key that the carrier gave you.'),
    }),
    output: z.null(),
    secret: { input: ['key'] },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: true,
      contacts: [input.carrier],
    }),
    describe: (input) => ({
      sentence: 'Connect your carrier.',
      fields: [{ label: 'Address', value: input.carrier }],
    }),
    apply: async (tx, input) => {
      const carrier = await readCarrier(tx);

      const kept = {
        value: input.key,
        sites: {
          origins: [input.carrier],
          methods: ['GET', 'POST'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
      } as const;

      const secret =
        carrier === null
          ? { ...kept, label: 'the key of your carrier' }
          : { ...kept, ref: carrier.keyRef };

      await keys.put(tx, secret);

      return done(null);
    },
  });

  const track = kit.operation({
    description:
      'Reads the page of a parcel at the carrier, and returns what it says. Use it to tell where a parcel is, or when it comes. To send a parcel somewhere else, use parcels_redirect.',
    input: z.strictObject({ parcel: parcelSchema }),
    output: z.object({ page: field.outsideText() }),
    refusal: noCarrier,
    describeRefusal,
    check: checkCarrier,
    impact: (_input, tx) => readImpact(tx, { changesData: false, undoable: true }),
    describe: (input) => ({ sentence: `Look up the parcel ${input.parcel}.`, fields: [] }),
    apply: async (tx, input) => {
      const carrier = await readCarrier(tx);

      return carrier === null
        ? refuse({ kind: 'no-carrier' as const })
        : tx.send({ carrier: carrier.origin, parcel: input.parcel });
    },
    send: {
      intent: z.object({ carrier: z.string(), parcel: z.string() }),
      retry: { kind: 'repeatable' },
      waitMs: 30_000,

      // Anyone may read the page, so the key stays here.
      attempt: async (intent, context) => {
        const reply = await context.network.fetch(`${intent.carrier}/parcels/${intent.parcel}`, {
          signal: context.signal,
        });

        requireAnswer(reply);

        const page = await reply.text();

        return { page: page.slice(0, PAGE_CHARS) };
      },
      record: (_tx, _intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;
        const answer = sent === null ? undefined : done(sent);

        return Promise.resolve(answer);
      },
    },
  });

  const redirect = kit.operation({
    description:
      'Has the carrier take a parcel to another address, and returns the number of the booking. Use it when {{ owner.name }} wants a parcel delivered somewhere else. To see where a parcel is, use parcels_track.',
    input: z.strictObject({
      parcel: parcelSchema,
      to: z.string().min(1).max(200).describe('Where the parcel should go instead.'),
    }),
    output: bookingSchema,
    refusal: noCarrier,
    describeRefusal,
    check: checkCarrier,
    impact: (_input, tx) => readImpact(tx, { changesData: true, undoable: false }),
    describe: (input) => ({
      sentence: `Have the parcel ${input.parcel} taken elsewhere.`,
      fields: [{ label: 'To', value: input.to }],
      approveLabel: 'Redirect',
    }),
    apply: async (tx, input) => {
      const carrier = await readCarrier(tx);

      return carrier === null
        ? refuse({ kind: 'no-carrier' as const })
        : tx.send({ carrier: carrier.origin, keyRef: carrier.keyRef, ...input });
    },
    send: {
      intent: redirectIntent,
      retry: { kind: 'never' },
      attempt: async (intent, context) => {
        const reply = await context.network.fetch(`${intent.carrier}${REDIRECTS_PATH}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ reference: context.key, parcel: intent.parcel, to: intent.to }),
          secret: keys.seal(intent.keyRef),
          signal: context.signal,
        });

        requireAnswer(reply);

        return readBooking(reply);
      },

      // The carrier keeps each booking under nixie's reference, so it can say whether one was made.
      probe: async (intent, context): Promise<ProbeResult<z.infer<typeof bookingSchema>>> => {
        const reply = await context.network.fetch(
          `${intent.carrier}${REDIRECTS_PATH}/${encodeURIComponent(context.key)}`,
          { secret: keys.seal(intent.keyRef), signal: context.signal },
        );

        // An attempt after the backup may have booked under a key that the backup doesn't hold.
        if (reply.status === 404 && !context.isRestored) {
          return { kind: 'missing' };
        }

        if (!reply.ok) {
          return { kind: 'unknown' };
        }

        const booking = await readBooking(reply);

        return { kind: 'landed', sent: booking };
      },
      record: (_tx, _intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;
        const answer = sent === null ? undefined : done(sent);

        return Promise.resolve(answer);
      },
    },
  });

  return kit.feature({
    about: 'look up a parcel on its way to {{ owner.name }}, and send it somewhere else.',
    operations: {
      'parcels.connect': connect,
      'parcels.track': track,
      'parcels.redirect': redirect,
    },
  });
}

function describeRefusal(): string {
  return 'No carrier is connected yet. Connect one first.';
}

// A carrier that says no did nothing. After any other failure nobody knows, so nixie looks first.
function requireAnswer(reply: Response): void {
  if (reply.status >= 400 && reply.status < 500) {
    throw new SendRefusedError(`the carrier answered ${String(reply.status)}`, {
      changed: 'nothing',
    });
  }

  if (!reply.ok) {
    throw new Error(`the carrier answered ${String(reply.status)}`);
  }
}

const BOOKING_CHARS = 200;

async function readBooking(reply: Response): Promise<z.infer<typeof bookingSchema>> {
  const answer: unknown = await reply.json();

  const parsed = bookingSchema.parse(answer);

  return { booking: parsed.booking.slice(0, BOOKING_CHARS) };
}
