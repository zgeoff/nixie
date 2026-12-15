import { isJSONWithin, pageMessageLimitBytes } from '@heynixie/contract';
import { z } from 'zod';
import { validateWidgetAssets } from '../../page/validate-widget-assets';
import { runWidgetPreview } from '../../preview/run-widget-preview';
import { readWidgetPlacement } from '../read-widget-placement';
import { refuseWidget } from '../refuse-widget';
import type { previewSchema } from '../schema/manifest-schema';
import { validateWidgetValue } from '../schema/validate-widget-value';
import type { WidgetContext, WidgetResult } from '../types';
import { buildWidgetPage } from './build-widget-page';
import { readBundle } from './read-bundle';
import { readWidget } from './read-widget';

type Preview = z.output<typeof previewSchema>;

export async function previewWidget(ctx: WidgetContext, input: Preview): Promise<WidgetResult> {
  const resolved = await readPreview(ctx, input);

  if ('refusalCode' in resolved) {
    return resolved;
  }

  const size = {
    width: input.width ?? 1280,
    height: input.height ?? 720,
    theme: input.theme ?? 'light',
  };

  const preview = await runWidgetPreview(ctx.options, resolved.content, size);

  return {
    result: {
      widget: resolved.widget,
      revision: resolved.revision,
      picture: preview.picture ? 'shown' : 'unavailable',
      errors: [...validateWidgetAssets(resolved.content), ...preview.errors],
    },
    images: preview.picture ? [preview.picture] : [],
    copies: [resolved.widget],
  };
}

async function readPreview(ctx: WidgetContext, input: Preview) {
  if (input.instance !== undefined) {
    if (input.widget !== undefined || input.revision !== undefined || input.inputs !== undefined) {
      return refuseWidget(
        'TARGET',
        'Preview an instance with its own saved inputs, or give a widget and sample inputs.',
      );
    }

    const placement = await readWidgetPlacement(ctx.options.log, input.instance, ctx.projects);

    if (!placement) {
      return refuseWidget('MISSING', 'No active instance has this name or ID.');
    }

    return placement;
  }

  const widget = await readWidget(ctx.options.log, input.widget ?? '');

  if (!widget) {
    return refuseWidget('MISSING', 'Give an instance or widget.');
  }

  const snapshot = { project: widget.row.widget_id, revision: input.revision ?? widget.row.draft };

  const bundle = await readBundle(ctx.projects, snapshot);

  if ('refusalCode' in bundle) {
    return bundle;
  }

  const inputs = z.record(z.string(), z.json()).parse(input.inputs ?? {});

  if (!isJSONWithin(inputs, pageMessageLimitBytes)) {
    return refuseWidget('TOO_LARGE', 'Keep sample inputs under 16 KiB.');
  }

  const errors = validateWidgetValue(bundle.manifest.inputs, inputs, 'inputs');

  if (errors.length > 0) {
    return refuseWidget('INVALID_INPUTS', 'Fix the sample inputs.', { errors });
  }

  const content = buildWidgetPage(bundle, snapshot.revision, '', inputs);

  if ('refusalCode' in content) {
    return content;
  }

  return {
    widget: snapshot.project,
    revision: snapshot.revision,
    content,
  };
}
