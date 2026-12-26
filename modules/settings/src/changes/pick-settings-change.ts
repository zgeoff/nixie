export interface CurrentSettings {
  readonly version: number;
  readonly values: Readonly<Record<string, unknown>>;

  // keys whose stored value no longer parses; a patch that names one always rewrites it
  readonly issueKeys: readonly string[];
}

export type SettingsStep =
  | { readonly kind: 'stale'; readonly current: number }
  | { readonly kind: 'unchanged' }
  | {
      readonly kind: 'apply';
      readonly version: number;
      readonly changed: readonly string[];
      readonly values: Readonly<Record<string, unknown>>;
    };

// What a parsed patch does to the current settings. A key whose value is already the same is left
// out, and a patch that changes nothing writes nothing, so no empty audit line appears.
export function pickSettingsChange(
  current: CurrentSettings,
  patch: Readonly<Record<string, unknown>>,
  base: number | undefined,
): SettingsStep {
  if (base !== undefined && base !== current.version) {
    return { kind: 'stale', current: current.version };
  }

  const changed = Object.keys(patch)
    .filter(
      (key) =>
        current.issueKeys.includes(key) ||
        JSON.stringify(patch[key]) !== JSON.stringify(current.values[key]),
    )
    .toSorted();

  if (changed.length === 0) {
    return { kind: 'unchanged' };
  }

  return {
    kind: 'apply',
    version: current.version + 1,
    changed,
    values: Object.fromEntries(changed.map((key) => [key, patch[key]])),
  };
}
