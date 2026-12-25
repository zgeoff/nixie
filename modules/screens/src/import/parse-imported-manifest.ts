import { buildKeptManifest } from '../widgets/build-kept-manifest.ts';
import { widgetManifest } from '../widgets/constants.ts';
import type { WidgetManifest } from '../widgets/constants.ts';

export interface ImportedManifest {
  readonly manifest: WidgetManifest;

  // the settings that nixie would refuse in an edit, by name
  readonly lost: readonly string[];
}

// The manifest of an earlier system as nixie keeps one, with each setting that nixie takes. It leaves
// out the pictures, whose files have other IDs in nixie.
export function parseImportedManifest(value: Readonly<Record<string, unknown>>): ImportedManifest {
  const settings = Object.entries(value).filter(([name]) => name !== 'images');
  const taken = settings.filter((setting) => parseSettings([setting]) !== null);
  const manifest = parseSettings(taken);

  // Settings that nixie takes one by one can be too long together.
  const lost =
    manifest === null ? settings : settings.filter((setting) => !taken.includes(setting));

  return { manifest: manifest ?? {}, lost: [...new Set(lost.map(([name]) => pickName(name)))] };
}

function parseSettings(settings: readonly (readonly [string, unknown])[]): WidgetManifest | null {
  const parsed = widgetManifest.safeParse(Object.fromEntries(settings));

  if (!parsed.success) {
    return null;
  }

  const kept = buildKeptManifest(parsed.data);

  return kept.problems.length === 0 ? kept.manifest : null;
}

// A name that nixie doesn't know is a word of the widget's own, which a report must not repeat.
function pickName(name: string): string {
  return Object.hasOwn(widgetManifest.shape, name) ? name : 'one that nixie has no name for';
}
