import { z } from 'zod';
import { expectedControl } from './page/expected-control.ts';
import { expectedFront } from './page/front.ts';

const tab = z.string();

// The page that an act was decided on. The guest counts the documents a tab has shown, so an act on
// one that the tab has left is refused.
const onPage = { tab, page: z.number().int() };
const onControl = { ...onPage, control: z.string(), expect: expectedControl };

// Whether the reply may hold a picture. It may not while the page holds what nixie typed there.
const withPicture = z.boolean();
const words = z.strictObject({ kind: z.literal('text'), text: z.string() });
const keyPress = z.strictObject({ kind: z.literal('keys'), keys: z.string() });
const typedValue = z.strictObject({ control: z.string(), value: z.string() });

const cardField = z.strictObject({
  control: z.string(),
  part: z.enum(['number', 'expiry', 'expiryMonth', 'expiryYear', 'securityCode']),
});

const expectedText = z.strictObject({ control: z.string(), text: z.string() });
const uploadFile = z.strictObject({ name: z.string(), mediaType: z.string(), base64: z.string() });
const names = z.array(z.string());
const point = { x: z.number().int(), y: z.number().int() };

// What nixie asks of the guest. Each request gets one reply.
export const guestAsk = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('open'), url: z.string(), withPicture }),
  z.strictObject({ kind: z.literal('navigate'), tab, url: z.string(), withPicture }),
  z.strictObject({ kind: z.literal('reload'), tab, withPicture }),
  z.strictObject({
    kind: z.literal('read'),
    tab,
    withPicture,

    // The origins whose frames the page is read without, each with the frames inside it.
    withheld: names.optional(),
  }),

  // A picture of one control of the page, cut to what the window shows of it.
  z.strictObject({ kind: z.literal('picture-control'), ...onControl }),
  z.strictObject({
    kind: z.literal('scroll'),
    tab,

    // up, down, or the control to bring into view
    to: z.string(),
    withPicture,
  }),
  z.strictObject({ kind: z.literal('close'), tab }),
  z.strictObject({ kind: z.literal('click'), ...onControl, withPicture }),
  z.strictObject({
    kind: z.literal('fill'),
    ...onControl,
    value: z.string(),
    isSubmitted: z.boolean(),
    withPicture,
  }),
  z.strictObject({ kind: z.literal('download'), ...onControl, maxBytes: z.number().int() }),
  z.strictObject({
    kind: z.literal('upload'),
    ...onControl,
    withPicture,
    files: z.array(uploadFile),
  }),

  // Hands the page the answer to its challenge, and reads it again.
  z.strictObject({ kind: z.literal('solve'), ...onPage, answer: z.string(), withPicture }),

  z.strictObject({ kind: z.literal('screen') }),
  z.strictObject({
    kind: z.literal('screen-click'),
    ...point,
    button: z.enum(['left', 'right']),
    expect: expectedFront,
  }),
  z.strictObject({
    kind: z.literal('screen-type'),
    typed: z.union([words, keyPress]),
    expect: expectedFront,
  }),
  z.strictObject({
    kind: z.literal('screen-scroll'),
    ...point,

    // steps, up when negative
    by: z.number().int(),
    expect: expectedFront,
  }),

  z.strictObject({
    kind: z.literal('run'),
    command: z.string(),
    timeLimitMs: z.number().int(),
    maxOutputBytes: z.number().int(),
  }),
  z.strictObject({ kind: z.literal('read-file'), path: z.string(), maxBytes: z.number().int() }),
  z.strictObject({ kind: z.literal('write-file'), path: z.string(), text: z.string() }),

  // Removes a file that a download just saved, at the path that its reply gave.
  z.strictObject({ kind: z.literal('discard-download'), path: z.string() }),

  // From here until the hand-back, the guest notes the sites that the browser shows.
  z.strictObject({
    kind: z.literal('take-over'),

    // Whether another page of the person goes on with a take-over whose page closed. The guest then
    // keeps the sites that it noted, and otherwise starts a new list.
    isGoingOn: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('hand-back') }),

  // Removes the cookies and the storage of each origin and its site.
  z.strictObject({ kind: z.literal('clear-sites'), origins: names }),

  // Types a password or a card. Once the guest has found every control it asks open-fill, and
  // types nothing before the answer.
  z.strictObject({
    kind: z.literal('type-secrets'),
    ...onPage,
    values: z.array(typedValue),
    fields: names,
    cardFields: z.array(cardField).exactOptional(),
    expect: z.array(expectedText),
    submit: z.string(),
  }),

  // Where the tab stands after a fill, once a bank's check over it is gone.
  z.strictObject({
    kind: z.literal('read-landing'),
    ...onPage,

    // The frames where the card was typed. A frame of any other origin over the page is the bank's
    // check.
    paymentOrigins: names,
    receiptOrigin: z.string().exactOptional(),
    timeLimitMs: z.number().int(),
  }),

  // The page as one HTML file, with every input's value left out.
  z.strictObject({ kind: z.literal('save-page'), ...onPage }),

  // Closes the browser in order and ends the guest.
  z.strictObject({ kind: z.literal('end') }),
]);

export type GuestAsk = z.infer<typeof guestAsk>;
