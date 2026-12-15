import { serverFeatures } from './server-features';

export const runtimeFeatures = serverFeatures.filter((provider) => 'part' in provider);
