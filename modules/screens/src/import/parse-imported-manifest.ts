import { isRecord } from '@zgeoff/std';
import { buildKeptManifest } from '../widgets/build-kept-manifest.ts';
import { widgetManifest } from '../widgets/constants.ts';
import type { WidgetManifest } from '../widgets/constants.ts';

// The manifest of an earlier system as nixie keeps one, or null when nixie could not hold it. It
// drops the pictures, whose files nixie doesn't have.
export function parseImportedManifest(value: unknown): WidgetManifest | null {
  if (!isRecord(value)) {
    return null;
  }

  const { images: _images, ...rest } = value;
  const parsed = widgetManifest.safeParse(rest);

  return parsed.success ? buildKeptManifest(parsed.data).manifest : null;
}
