import type { MemberUses } from './types.ts';

// The members that stay though no product code reads them, or sets them.
const keptMembers = new Set([
  // the kernel digests the whole card, so an answer to an older one is stale
  'basis',

  // zod gives an input's problem these
  'divisor',
  'inclusive',

  // the browser reads each when it asks for a passkey
  'alg',
  'attestation',
  'authenticatorSelection',
  'displayName',
  'requireResidentKey',
  'residentKey',
  'rp',
  'rpId',
  'userVerification',

  // the caller of an operation reads each in its result
  'hasTimedOut',
  'isPicked',
  'isStoppedEarly',
  'isTicked',
  'canFire',
  'seenAtMs',
  'setAtMs',

  // the export of the log writes it
  'sizeBytes',

  // the log line of a failed sandbox holds it
  'doing',

  // the guest sends it, and the views that a store holds have it
  'takesPassword',

  // the text of the call prompt names it
  'talk',

  // the type error of a feature without the tables shows its words
  'missingTables',

  // a distribution whose conversation has one agent installs it
  'legacyFeature',

  // a screen picks each icon by its name, written in a string
  'back',
  'mic',
  'tick',

  // the preset turns every colour of the palette into a token, and a style names it in a string
  'borderStrong',
  'lipPink',
  'lipPlain',
  'lipSky',
  'scrim',
  'textMuted',
]);

// Returns one line per member of a public type that no product code reads, or sets. Each name is a
// line of the public names, such as "@yard/shed Bed.rows". Only tests use a test helper.
export function collectMemberFaults(names: readonly string[], uses: MemberUses): string[] {
  return names.flatMap((name) => {
    const member = pickMember(name);

    if (member === null || keptMembers.has(member) || name.includes('/test-utils')) {
      return [];
    }

    if (!uses.read.has(member)) {
      return [
        `${name} is a member that no product code reads. Remove it, and add it in the change that first reads it. A use in a test doesn't count, and neither does code that only passes it on`,
      ];
    }

    return uses.set.has(member)
      ? []
      : [
          `${name} is a member that no product code sets, so whatever reads it never finds a value. Remove it, and what reads it. A use in a test doesn't count, and neither does code that only passes it on`,
        ];
  });
}

// The last name of a line, or null for a line with no member, and for a name that queries and calls
// write in a string: a table, a column or an operation.
function pickMember(name: string): string | null {
  return /\.(?<member>[A-Za-z$][A-Za-z\d$]*)$/u.exec(name)?.groups?.['member'] ?? null;
}
