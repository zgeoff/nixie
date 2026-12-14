import type { JSONObject } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import type { makeDeviceToolCaller } from './make-device-tool-caller';

export interface PageSeed {
  readonly files?: readonly { path: string; body: string }[];
  readonly inputs?: JSONObject;
  readonly events?: JSONObject;
  readonly html: string;
  readonly images?: readonly string[] | undefined;
  readonly packages?: readonly string[] | undefined;
  readonly fetches?:
    | readonly { readonly url: string; readonly refreshMinutes?: number | undefined }[]
    | undefined;
}

interface WidgetSeedContext {
  readonly call: ReturnType<typeof makeDeviceToolCaller>;
}

export async function seedWidget(ctx: WidgetSeedContext, page: PageSeed): Promise<string> {
  const name = crypto.randomUUID();

  const draft = await ctx.call('widget.write', {
    name,
    files: [{ path: 'index.html', body: page.html }, ...(page.files ?? [])],
    ...(page.events === undefined ? {} : { events: page.events }),
    ...(page.images ? { images: [...page.images] } : {}),
    ...(page.packages ? { packages: [...page.packages] } : {}),
    ...(page.fetches
      ? {
          sources: page.fetches.map((source) =>
            source.refreshMinutes === undefined
              ? { url: source.url }
              : { url: source.url, refreshMinutes: source.refreshMinutes },
          ),
        }
      : {}),
  });

  invariant(draft.status === 'ok');

  const widget = draft.result['widget'];
  const revision = draft.result['revision'];

  invariant(
    typeof widget === 'string' && typeof revision === 'string',
    JSON.stringify(draft.result),
  );

  const published = await ctx.call('widget.publish', { widget, revision });

  invariant(
    published.status === 'ok' && published.result['published'] === revision,
    JSON.stringify(published),
  );

  const created = await ctx.call('widget.instantiate', { widget, name, inputs: page.inputs ?? {} });

  invariant(created.status === 'ok');

  const instance = created.result['instance'];

  invariant(typeof instance === 'string', JSON.stringify(created.result));

  return instance;
}
