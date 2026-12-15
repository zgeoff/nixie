import { ringDelivery } from '../call/ring-delivery';
import { speechProvider } from '../call/speech-provider';
import { computerProvider } from '../computer/computer-provider';
import { toolEndpoint } from '../part/tool-endpoint';
import { cardProvider } from './card-provider';
import { serverFeatures } from './server-features';

export const serverAssembly = {
  features: serverFeatures,
  providers: [cardProvider, speechProvider, ringDelivery, computerProvider, toolEndpoint],
} as const;
