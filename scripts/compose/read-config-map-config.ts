export function readConfigMapConfig(documents: unknown): unknown {
  const configMaps = Array.isArray(documents) ? documents : [documents];

  for (const configMap of configMaps) {
    const text = readField(readField(configMap, 'data'), 'config.yaml');

    if (typeof text === 'string') {
      return Bun.YAML.parse(text);
    }
  }

  return undefined;
}

function readField(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const field: unknown = Reflect.get(value, key);

  return field;
}
