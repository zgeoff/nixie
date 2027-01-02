import type { ImageModel, ImagesSettings } from './types.ts';

// What nixie knows of a profile's model, from the list of its account or from the built-in one.
// undefined for a model ID that the user typed.
export function findImageModel(
  settings: Pick<ImagesSettings, 'catalogues' | 'providers'>,
  profile: Pick<ImagesSettings['profiles'][string], 'connectionID' | 'model' | 'provider'>,
): ImageModel | undefined {
  const catalogue = settings.catalogues?.find(
    (item) => item.connectionID === profile.connectionID && item.provider === profile.provider,
  );

  const provider = settings.providers.find((item) => item.id === profile.provider);

  return [...(catalogue?.models ?? []), ...(provider?.models ?? [])].find(
    (item) => item.model === profile.model,
  );
}
