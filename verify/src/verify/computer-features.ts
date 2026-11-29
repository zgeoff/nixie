import { buildFeatureFiles } from './build-feature-files';

// The features that use the assistant's computer, which the registry lists after the notebook.
export const computerFeatures = [
  {
    name: 'computer-shell',
    summary: 'Write and read back a shell file',
    ...buildFeatureFiles('computer-shell'),
  },
  {
    name: 'computer-browser',
    summary: "Open a page in the assistant's browser",
    ...buildFeatureFiles('computer-browser'),
  },
  {
    name: 'computer-screen',
    summary: "Click a point of the assistant's desktop",
    ...buildFeatureFiles('computer-screen'),
  },
  {
    name: 'computer-watch',
    summary: "Watch the assistant's desktop",
    ...buildFeatureFiles('computer-watch'),
  },
  {
    name: 'computer-off',
    summary: 'Turn the computer off',
    ...buildFeatureFiles('computer-off'),
  },
  {
    name: 'trusted-places',
    summary: 'Trust a site once',
    ...buildFeatureFiles('trusted-places'),
  },
  {
    name: 'place-trust-card',
    summary: 'Trust a place from a card',
    ...buildFeatureFiles('place-trust-card'),
  },
] as const;
