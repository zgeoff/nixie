import type { DefaultSignIn, PutSecret } from '@heynixie/secrets';
import { STORY_MARK } from './constants.ts';

const SITE = 'https://tools.orchard.test';

// The one service that every sign-in of the story uses.
export const STORY_ACCOUNTS = 'https://accounts.orchard.test';

// Every value is invented. No action carries a value or a label, so each one holds the story's mark itself,
// except the code of the shed door. Each optional field of a stored secret is in one entry and not in another.
export const STORY_SECRETS: ReadonlyMap<string, PutSecret> = new Map<string, PutSecret>([
  [
    'seed-shop',
    {
      value: `${STORY_MARK}-seed-key-foxglove`,
      label: `${STORY_MARK} Seed shop`,
      shortID: 'acc_7k2d',
    },
  ],
  ['bulb-shop', { value: `${STORY_MARK}-bulb-key-bluebell`, label: `${STORY_MARK} Bulb shop` }],
  [
    'tool-shop',
    {
      value: `${STORY_MARK}-tool-key-hollyhock`,
      label: `${STORY_MARK} Tool shop`,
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
    'weather-station',
    {
      value: `${STORY_MARK}-weather-key-snowdrop`,
      label: `${STORY_MARK} Weather station`,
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
      value: `${STORY_MARK}-map-key-marigold`,
      label: `${STORY_MARK} Map`,
      sites: { origins: [SITE], methods: ['GET'], placement: { kind: 'query', name: 'key' } },
    },
  ],
  [
    'ledger',
    {
      value: `${STORY_MARK}-ledger-key-primrose`,
      label: `${STORY_MARK} Ledger`,
      sites: { origins: [SITE], methods: ['GET'], placement: { kind: 'basic', user: 'gardener' } },
    },
  ],
  [
    'gate',
    {
      value: `${STORY_MARK}-gate-key-honesty`,
      label: `${STORY_MARK} Gate`,
      sites: { origins: [SITE], methods: [], placement: { kind: 'typed' } },
    },
  ],
  [
    'gift-card',
    {
      value: JSON.stringify({ number: `${STORY_MARK}-gift-card-daisy`, pin: '4471' }),
      label: `${STORY_MARK} Gift card`,
      sites: {
        origins: [SITE],
        methods: [],
        placement: {
          kind: 'typed',
          parts: { number: { hide: 'as-text' }, pin: { hide: 'as-lone-digits' } },
        },
      },
    },
  ],

  // Too short to scrub. The list says so only when it reads the value, which no operation returns.
  ['shed-door', { value: '4417', label: `${STORY_MARK} Shed door` }],
  [
    'workbench',
    {
      value: `${STORY_MARK}-workbench-key-yarrow`,
      label: `${STORY_MARK} Workbench`,
      sites: {
        origins: [SITE],
        methods: ['POST'],
        placement: { kind: 'stand-in', header: 'x-bench-key', standIn: 'bench-stand-in' },
      },
    },
  ],
  [
    'potting-bench',
    {
      value: `${STORY_MARK}-potting-key-campion`,
      label: `${STORY_MARK} Potting bench`,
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
    'orchard-account',
    {
      value: `${STORY_MARK}-orchard-refresh-1`,
      label: `${STORY_MARK} Orchard account`,
      shortID: 'acc_3m9q',
      sites: {
        origins: [SITE],
        methods: ['GET'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
    },
  ],
  [
    'market-client',
    {
      value: `${STORY_MARK}-market-client-secret`,
      label: `${STORY_MARK} Market client`,
      sites: { origins: [STORY_ACCOUNTS], methods: ['POST'], placement: { kind: 'client' } },
    },
  ],
  ['meadow-account', buildAccount('Meadow account')],
  [
    'greenhouse-key',
    { make: 'key-pair', label: `${STORY_MARK} Greenhouse key`, shortID: 'key_5t8w' },
  ],
  ['cold-frame-key', { make: 'key-pair', label: `${STORY_MARK} Cold frame key` }],
  [
    'nursery-login',
    {
      make: { maxLength: 24 },
      label: `${STORY_MARK} Nursery login`,
      sites: [
        { origins: [SITE], methods: [], placement: { kind: 'typed' } },
        { origins: [STORY_ACCOUNTS], methods: [], placement: { kind: 'typed' } },
      ],
    },
  ],
  [
    'bank-card',
    {
      value: JSON.stringify({ number: `${STORY_MARK}-bank-card-teasel` }),
      label: `${STORY_MARK} Bank card`,
      sites: {
        approvedByAction: true,
        placement: {
          kind: 'typed',
          parts: { number: { hide: 'as-text' } },
          whileTyped: 'hold-tab',
        },
      },
    },
  ],
  ['marsh-account', buildAccount('Marsh account')],
  ['hill-account', buildAccount('Hill account')],
  ['pond-account', buildAccount('Pond account')],
  ['wood-account', buildAccount('Wood account')],
  ['moor-account', buildAccount('Moor account')],
]);

// The sign-in of each account, which the shed gives a type of its own.
export const STORY_SIGN_INS = {
  orchard: {
    ...buildSignIn('/replaces', '/agrees'),
    authorizeURL: `${STORY_ACCOUNTS}/asks`,
    clientSecret: {
      read: () =>
        Promise.resolve({
          kind: 'present' as const,
          value: `${STORY_MARK}-orchard-client-secret`,
        }),
    },
    format: 'json' as const,
  },
  meadow: { ...buildSignIn('/keeps'), resource: 'https://meadow.orchard.test/feed' },
  marsh: buildSignIn('/ends'),
  hill: buildSignIn('/keeps', '/agrees'),
  pond: buildSignIn('/keeps', '/refuses'),
  wood: buildSignIn('/keeps', '/silent'),
  moor: buildSignIn('/silent'),
};

// A sign-in whose service answers as the paths say.
function buildSignIn(tokenPath: string, revokePath?: string): DefaultSignIn {
  return {
    tokenURL: `${STORY_ACCOUNTS}${tokenPath}`,
    ...(revokePath === undefined ? {} : { revokeURL: `${STORY_ACCOUNTS}${revokePath}` }),
    origins: [STORY_ACCOUNTS],
    clientID: 'nixie-shed',
  };
}

function buildAccount(label: string): PutSecret {
  return {
    value: `${STORY_MARK}-${label.toLowerCase().replace(' ', '-')}-refresh`,
    label: `${STORY_MARK} ${label}`,
  };
}
