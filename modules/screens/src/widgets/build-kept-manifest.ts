import { buildValueProblems } from '@heynixie/screen-page';
import { WIDGET_LIMITS } from '../constants.ts';
import { parsePackageSpec } from '../packages/parse-package-spec.ts';
import { isValidPath } from '../project/is-valid-path.ts';
import type { WidgetManifest } from './constants.ts';
import { parseSourceURL } from './parse-source-url.ts';

export interface KeptManifest {
  readonly manifest: WidgetManifest;
  readonly problems: readonly string[];
}

// The manifest as nixie keeps it, with what is wrong with its shape. Each address is in the form that a
// later check and request use, so nothing checks one form and asks for another.
export function buildKeptManifest(manifest: WidgetManifest): KeptManifest {
  const sources = (manifest.sources ?? []).map((source) => ({
    given: source.url,
    source: { ...source, url: parseSourceURL(source.url) ?? source.url },
    isValid: parseSourceURL(source.url) !== null,
  }));

  const urls = sources.map((entry) => entry.source.url);

  const kept: WidgetManifest = {
    ...manifest,
    ...(manifest.sources === undefined
      ? {}
      : {
          sources: sources
            .filter((entry, index) => urls.indexOf(entry.source.url) === index)
            .map((entry) => entry.source),
        }),
  };

  const isTooLong = Buffer.byteLength(JSON.stringify(kept)) > WIDGET_LIMITS.manifestBytes;

  return {
    manifest: kept,
    problems: [
      ...(isTooLong ? ['The manifest is longer than 32 KiB.'] : []),
      ...(kept.entry === undefined || isValidPath(kept.entry)
        ? []
        : [`The entry ${kept.entry} is not a path inside the widget.`]),
      ...sources
        .filter((entry) => !entry.isValid)
        .map(
          (entry) => `The source ${entry.given} is not an https address without a sign-in or a #.`,
        ),
      ...(kept.packages ?? [])
        .filter((spec) => parsePackageSpec(spec) === null)
        .map(
          (spec) =>
            `The package ${spec} is not a name and an exact version, such as chart.js@4.4.6.`,
        ),
      ...(kept.inputs === undefined ? [] : buildValueProblems(kept.inputs, undefined, 'inputs')),
      ...Object.entries(kept.events ?? {}).flatMap(([name, schema]) =>
        buildValueProblems(schema, undefined, name),
      ),
    ],
  };
}
