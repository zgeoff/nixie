import { serverProviders } from './server-providers';

export const runtimeFeatures = Object.values(serverProviders).filter(
  (provider) => 'part' in provider,
);
