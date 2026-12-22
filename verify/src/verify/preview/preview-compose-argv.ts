import { previewCheckout } from './preview-checkout.ts';

export const previewComposeArgv = [
  'docker',
  'compose',
  '--file',
  `${previewCheckout}/preview/compose.yaml`,
] as const;
