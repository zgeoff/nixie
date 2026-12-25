import { UNKNOWN_AUTHORITY_NOTE } from '../constants.ts';

// Every note in a starter set that v1 shipped, of any ruling, because you could change a shipped
// rule's ruling and leave its note. An imported ask or deny is written in your name, so a note here
// would read as your words.
const V1_SHIPPED_NOTES: ReadonlySet<string> = new Set([
  'A bound coding session takes input without a new ask.',
  'A coding session starts or joins only with your approval, even one you asked for.',
  "A command runs on nixie's own computer, which holds none of your vault secrets.",
  'A memory write applies at once, with a notice you can undo it from.',
  'A saved password signs in at once. A locked entry still asks.',
  'A send to someone you know, to yourself or to a place of the task goes. Any other asks.',
  'A send to someone you know, to yourself, to your assistant or to a place of the task goes. Any other asks.',
  'A task without the persona reads your memory only with your approval.',
  'A task you define or remove, or a wake rule, applies at once. Widening a rule still asks.',
  'A wake rule for your mail applies at once.',
  'An export, such as a memory or event log export, leaves nixie.',
  'Ask before any other deletion.',
  'Changing the password of an account nixie did not create asks first.',
  'Reading and fetching change nothing.',
  'Retry cleanup only for erasures already authorised.',
  'Stopping a session that nixie started needs no ask.',
  'The assistant can forget its notes, received texts and drawings.',
  'The destination limits still bound every send.',
  'The service can restore what a write changes.',
  'The start call already met your rules, so its spawn needs no second ask.',
  'The tool installs an exact version and checks its hash against the registry.',
  'The user is at the screen, and a hand-back only returns the computer to the assistant.',
  "Your bank's limit on each card caps the spending.",
  'nixie signs up at once on a site you know, and asks before signing up anywhere else.',
  'nixie starts a coding session at once on a repository host you know. Any other start, and a join, asks.',
]);

// Whether an imported rule's note holds words that you never wrote: v1's own, or the import's own at
// the end of one.
export function isV1ShippedNote(note: string): boolean {
  return V1_SHIPPED_NOTES.has(note) || note.endsWith(UNKNOWN_AUTHORITY_NOTE);
}
