// Returns the compressed bytes that an image manifest holds: its config and each layer.
export function sumManifestBytes(manifest: unknown): number {
  if (typeof manifest !== 'object' || manifest === null) {
    throw new Error('the image manifest is not an object');
  }

  if (!('config' in manifest) || !('layers' in manifest) || !Array.isArray(manifest.layers)) {
    throw new Error('the image manifest has no config or no layers');
  }

  const layers: unknown[] = manifest.layers;

  return layers.reduce<number>((sum, layer) => sum + readSize(layer), readSize(manifest.config));
}

function readSize(value: unknown): number {
  if (
    typeof value === 'object' &&
    value !== null &&
    'size' in value &&
    typeof value.size === 'number'
  ) {
    return value.size;
  }

  throw new Error('the image manifest has a config or a layer with no size');
}
