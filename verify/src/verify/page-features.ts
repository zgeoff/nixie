import { buildFeatureFiles } from './build-feature-files';

// The features that browse a page of what the assistant keeps, which the registry lists after the
// calls.
export const pageFeatures = [
  {
    name: 'rule-conflicts',
    summary: 'Resolve a rule conflict',
    ...buildFeatureFiles('rule-conflicts'),
  },
  {
    name: 'drawing',
    summary: 'Draw and edit a picture',
    ...buildFeatureFiles('drawing'),
  },
  {
    name: 'images-page',
    summary: 'Browse and forget images',
    ...buildFeatureFiles('images-page'),
  },
  {
    name: 'places-page',
    summary: 'Manage places',
    ...buildFeatureFiles('places-page'),
  },
  {
    name: 'notebook-pages',
    summary: 'Browse, retire and forget notes',
    ...buildFeatureFiles('notebook-pages'),
  },
  {
    name: 'google-connections',
    summary: 'Connect a Google account and forget it',
    ...buildFeatureFiles('google-connections'),
  },
  {
    name: 'google-off',
    summary: 'Turn Google off',
    ...buildFeatureFiles('google-off'),
  },
  {
    name: 'admin-page',
    summary: 'Read health, meet the passkey',
    ...buildFeatureFiles('admin-page'),
  },
  {
    name: 'notices-page',
    summary: 'Turn notices on',
    ...buildFeatureFiles('notices-page'),
  },
  {
    name: 'vault-page',
    summary: 'Read the vault and meet its passkey check',
    ...buildFeatureFiles('vault-page'),
  },
  {
    name: 'wallet-card',
    summary: 'Add a payment card to the vault, and meet its passkey check',
    ...buildFeatureFiles('wallet-card'),
  },
  {
    name: 'wallet-pay',
    summary: 'Pay with a card from the vault, up to its approval card',
    ...buildFeatureFiles('wallet-pay'),
  },
  {
    name: 'vault-sign-in',
    summary: 'Sign in to an account from the vault',
    ...buildFeatureFiles('vault-sign-in'),
  },
  {
    name: 'vault-sign-up',
    summary: 'Sign up for an account, with the vault holding its password',
    ...buildFeatureFiles('vault-sign-up'),
  },
  {
    name: 'mcp-servers',
    summary: 'Connect an MCP server, and call its tool',
    ...buildFeatureFiles('mcp-servers'),
  },
] as const;
