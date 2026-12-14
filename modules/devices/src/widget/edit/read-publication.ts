import { readImageState } from '@heynixie/connectors/image';
import { parsePackageSpec } from '@heynixie/contract';
import type { z } from 'zod';
import { pickDeclaredFetches } from '../../fetch/pick-declared-fetches';
import { readDevicePackage } from '../../package/read-device-packages';
import { validateWidgetAssets } from '../../page/validate-widget-assets';
import { buildWidgetPage } from '../read/build-widget-page';
import { readBundle } from '../read/read-bundle';
import { readWidget } from '../read/read-widget';
import { refuseWidget } from '../refuse-widget';
import type { publishSchema } from '../schema/manifest-schema';
import { validateWidgetValue } from '../schema/validate-widget-value';
import type { WidgetContext } from '../types';

export async function readPublication(ctx: WidgetContext, input: z.output<typeof publishSchema>) {
  const widget = await readWidget(ctx.options.log, input.widget);

  if (!widget || widget.row.retired === 1) {
    return refuseWidget('MISSING', 'Choose an active widget.');
  }

  if (widget.row.draft !== input.revision) {
    return refuseWidget('STALE', 'Publish the current draft.', { revision: widget.row.draft });
  }

  const snapshot = { project: widget.row.widget_id, revision: widget.row.draft };

  const bundle = await readBundle(ctx.projects, snapshot);

  if ('refusalCode' in bundle) {
    return bundle;
  }

  const content = buildWidgetPage(bundle, snapshot.revision, '', {});

  if ('refusalCode' in content) {
    return content;
  }

  const errors = validateWidgetValue(bundle.manifest.inputs, undefined, 'inputs');

  for (const [name, event] of Object.entries(bundle.manifest.events ?? {})) {
    errors.push(...validateWidgetValue(event, undefined, name));
  }

  const packageFiles = new Map<string, readonly string[]>();

  for (const spec of content.packages ?? []) {
    const parsed = parsePackageSpec(spec);

    const found =
      parsed === null
        ? null
        : await readDevicePackage(ctx.options.log.writer.db, parsed.name, parsed.version);

    if (found === null) {
      errors.push(`Unknown package ${spec}.`);
    } else {
      packageFiles.set(spec, found.files);
    }
  }

  errors.push(...validateWidgetAssets(content, packageFiles));

  for (const image of content.images ?? []) {
    const found = await readImageState(ctx.options.log, image);

    if (found.state !== 'ok') {
      errors.push(`Unknown image ${image}.`);
    }
  }

  if (errors.length > 0) {
    return refuseWidget(
      'INVALID_PAGE',
      'Fix these declarations or file references before publishing.',
      { errors },
    );
  }

  const fetches = content.fetches ?? [];
  const fetching = ctx.options.fetching;

  if (fetches.length === 0) {
    return { snapshot, bundle, hosts: [] };
  }

  if (!fetching) {
    return refuseWidget('FETCHES_UNAVAILABLE', 'This server cannot refresh data sources.');
  }

  const picked = pickDeclaredFetches(fetches, fetching.checkAddress);

  if (
    picked.status === 'refused' ||
    fetches.some((source) => fetching.scanURL(source.url) !== null)
  ) {
    return refuseWidget('BAD_FETCH', 'Use distinct public HTTPS URLs without credentials.');
  }

  return { snapshot, bundle, hosts: picked.hosts };
}
