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
    summary: 'Draw a picture, edit it, and list both',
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
    summary: 'Open the page that turns notices on',
    ...buildFeatureFiles('notices-page'),
  },
  {
    name: 'mcp-servers',
    summary: 'Connect an MCP server, and call its tool',
    ...buildFeatureFiles('mcp-servers'),
  },
] as const;
