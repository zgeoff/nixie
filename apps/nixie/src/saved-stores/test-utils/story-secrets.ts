import type { PutSecret, SignIn } from '@heynixie/secrets';

const SITE = 'https://tools.orchard.test';
const ACCOUNTS = 'https://accounts.orchard.test';

// Every value is invented, and is no short number, because the scrub would cut that out of any random ID
// that holds it. Each optional field of a stored secret is in one entry and not in another.
export const STORY_SECRETS: ReadonlyMap<string, PutSecret> = new Map<string, PutSecret>([
  ['seed shop', { value: 'seed-key-foxglove', label: 'Seed shop', shortID: 'acc_7k2d' }],
  ['bulb shop', { value: 'bulb-key-bluebell', label: 'Bulb shop' }],
  [
    'tool shop',
    {
      value: 'tool-key-hollyhock',
      label: 'Tool shop',
      sites: {
        origins: [SITE],
        hostSuffixes: ['.api.orchard.test'],
        paths: ['/tools/'],
        methods: ['GET', 'POST'],
        placement: { kind: 'header', header: 'x-tool-key' },
      },
    },
  ],
  [
    'weather station',
    {
      value: 'weather-key-snowdrop',
      label: 'Weather station',
      sites: {
        origins: [SITE],
        methods: ['GET'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
    },
  ],
  [
    'map',
    {
      value: 'map-key-marigold',
      label: 'Map',
      sites: { origins: [SITE], methods: ['GET'], placement: { kind: 'query', name: 'key' } },
    },
  ],
  [
    'ledger',
    {
      value: 'ledger-key-primrose',
      label: 'Ledger',
      sites: { origins: [SITE], methods: ['GET'], placement: { kind: 'basic', user: 'gardener' } },
    },
  ],
  [
    'gate',
    {
      value: 'gate-key-honesty',
      label: 'Gate',
      sites: { origins: [SITE], methods: [], placement: { kind: 'typed' } },
    },
  ],
  [
    'gift card',
    {
      value: 'gift-card-daisy',
      label: 'Gift card',
      sites: {
        origins: [SITE],
        methods: [],
        placement: { kind: 'typed', cardPart: 'number' },
      },
    },
  ],
  [
    'workbench',
    {
      value: 'workbench-key-yarrow',
      label: 'Workbench',
      sites: {
        origins: [SITE],
        methods: ['POST'],
        placement: { kind: 'stand-in', header: 'x-bench-key', standIn: 'bench-stand-in' },
      },
    },
  ],
  [
    'potting bench',
    {
      value: 'potting-key-campion',
      label: 'Potting bench',
      sites: {
        origins: [SITE],
        methods: ['POST'],
        placement: {
          kind: 'stand-in',
          header: 'authorization',
          standIn: 'potting-stand-in',
          scheme: 'bearer',
        },
      },
    },
  ],
  [
    'orchard account',
    {
      value: 'orchard-refresh-1',
      label: 'Orchard account',
      shortID: 'acc_3m9q',
      sites: {
        origins: [SITE],
        methods: ['GET'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
      signIn: {
        ...buildSignIn('/replaces', '/agrees'),
        clientSecret: 'orchard-client-secret',
        format: 'json',
      },
    },
  ],
  ['meadow account', buildAccount('Meadow account', buildSignIn('/keeps'))],
  ['marsh account', buildAccount('Marsh account', buildSignIn('/ends'))],
  ['hill account', buildAccount('Hill account', buildSignIn('/keeps', '/agrees'))],
  ['pond account', buildAccount('Pond account', buildSignIn('/keeps', '/refuses'))],
  ['wood account', buildAccount('Wood account', buildSignIn('/keeps', '/silent'))],
  ['moor account', buildAccount('Moor account', buildSignIn('/silent'))],
]);

// A sign-in whose service answers as the paths say.
function buildSignIn(tokenPath: string, revokePath?: string): SignIn {
  return {
    tokenURL: `${ACCOUNTS}${tokenPath}`,
    ...(revokePath === undefined ? {} : { revokeURL: `${ACCOUNTS}${revokePath}` }),
    origins: [ACCOUNTS],
    clientID: 'nixie-shed',
  };
}

function buildAccount(label: string, signIn: SignIn): PutSecret {
  return { value: `${label.toLowerCase().replace(' ', '-')}-refresh`, label, signIn };
}
