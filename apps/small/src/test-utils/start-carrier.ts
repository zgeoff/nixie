import { z } from 'zod';

const bookingSchema = z.object({ reference: z.string(), parcel: z.string(), to: z.string() });

type Booking = Readonly<z.infer<typeof bookingSchema>>;

export interface Carrier {
  readonly origin: string;

  // The method and path of each request, with the key that came with it or null, in order.
  readonly asked: readonly (readonly [request: string, authorization: string | null])[];

  // What it booked, in order. It books a redirect before it answers.
  readonly bookings: readonly Booking[];

  // Answers no redirect from here on, though it books each.
  readonly fallSilent: () => void;

  // Neither books nor answers the next redirect, as when a connection drops on the way.
  readonly loseNextRedirect: () => void;
  readonly dispose: () => Promise<void>;
}

// A carrier on this machine. Its page of a parcel is open to anyone, and a redirect takes the key.
export function startCarrier(key: string): Carrier {
  const asked: [string, string | null][] = [];
  const bookings: Booking[] = [];
  const mood = { isSilent: false, losesNext: false };

  const toAnswer = (booking: Booking) =>
    Response.json({ booking: `RD${String(bookings.indexOf(booking) + 1)}` });

  const answerRequest = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;

    asked.push([`${request.method} ${path}`, request.headers.get('authorization')]);

    if (path.startsWith('/parcels/')) {
      return new Response('Out for delivery with the van to Fern Street.');
    }

    if (request.headers.get('authorization') !== `Bearer ${key}`) {
      return new Response('who are you', { status: 401 });
    }

    if (request.method === 'POST') {
      const body: unknown = await request.json();

      const booking = bookingSchema.parse(body);

      if (mood.losesNext) {
        mood.losesNext = false;

        return new Promise<Response>(() => {});
      }

      bookings.push(booking);

      return mood.isSilent ? new Promise<Response>(() => {}) : toAnswer(booking);
    }

    const found = bookings.find((booking) => path === `/redirects/${booking.reference}`);

    return found === undefined ? new Response('no booking', { status: 404 }) : toAnswer(found);
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  return {
    origin: `http://127.0.0.1:${String(server.port)}`,
    asked,
    bookings,
    fallSilent: () => {
      mood.isSilent = true;
    },
    loseNextRedirect: () => {
      mood.losesNext = true;
    },
    dispose: () => server.stop(true),
  };
}
