import type { ScreensOptions } from '../types.ts';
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
export function parseImportedManifest(
  value: Readonly<Record<string, unknown>>,
  isPublicSite: ScreensOptions['isPublicSite'],
): ImportedManifest {
  const settings = Object.entries(value).filter(([name]) => name !== 'images');
  const taken = settings.filter((setting) => parseSettings([setting], isPublicSite) !== null);
  const manifest = parseSettings(taken, isPublicSite);

  // Settings that nixie takes one by one can be too long together.
  const lost =
    manifest === null ? settings : settings.filter((setting) => !taken.includes(setting));

  return { manifest: manifest ?? {}, lost: [...new Set(lost.map(([name]) => pickName(name)))] };
}

function parseSettings(
  settings: readonly (readonly [string, unknown])[],
  isPublicSite: ScreensOptions['isPublicSite'],
): WidgetManifest | null {
  const parsed = widgetManifest.safeParse(Object.fromEntries(settings));

  if (!parsed.success) {
    return null;
  }

  const kept = buildKeptManifest(parsed.data);

  if (kept.problems.length > 0) {
    return null;
  }

  const sources = kept.manifest.sources ?? [];

  return sources.every((source) => isPublicSite(new URL(source.url).origin)) ? kept.manifest : null;
}

// A name that nixie doesn't know is a word of the widget's own, which a report must not repeat.
function pickName(name: string): string {
  return Object.hasOwn(widgetManifest.shape, name) ? name : 'one that nixie has no name for';
}
