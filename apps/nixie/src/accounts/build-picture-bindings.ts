interface Binding {
  readonly provider: string;
  readonly connectionID: string | null;
}

export function buildPictureBindings(imported: ReadonlyMap<string, Binding>, renamed: boolean) {
  const bindings = new Map(imported);

  for (const binding of imported.values()) {
    bindings.set(binding.provider, binding);
  }

  if (renamed && !bindings.has('openai')) {
    bindings.set('openai', { provider: 'openai-key', connectionID: null });
  }

  return bindings;
}
