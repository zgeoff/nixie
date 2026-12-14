import type { ScriptedModelRequest } from '@heynixie/testing';
import { getDeviceID } from './get-device-id';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

export interface LayoutReply {
  readonly toolUse: {
    readonly name: string;
    readonly input:
      | Readonly<Record<string, unknown>>
      | ((body: ScriptedBody) => Readonly<Record<string, unknown>>);
  };
}

export type LayoutStep =
  | 'set'
  | 'update'
  | 'save'
  | 'change'
  | 'restore'
  | 'preview'
  | 'page'
  | 'message'
  | 'install'
  | 'package'
  | 'place';

// The calls of each step of the device-layout action. Each call names the device by the ID that
// the list result gave the model.
export function buildLayoutReplies(step: LayoutStep): readonly LayoutReply[] {
  const listing: LayoutReply = { toolUse: { name: 'mcp__nixie__device_list', input: {} } };

  if (step === 'preview') {
    return [
      listing,
      {
        toolUse: {
          name: 'mcp__nixie__device_preview',
          input: (body: ScriptedBody) => ({ device: getDeviceID(body, { kind: 'screen' }) }),
        },
      },
    ];
  }

  if (step === 'page') {
    return [
      listing,
      ...buildWidgetReplies(
        'Echo',
        "<p id=\"seen\">Waiting</p><script>nixie.onMessage((data) => { document.getElementById('seen').textContent = 'Got ' + data.text; nixie.send('echo', data); });</script>",
      ),
      buildInstanceReply('Echo', 'Listener', {}),
      buildRegionReply('pond', 'Listener'),
    ];
  }

  if (step === 'install') {
    return [
      {
        toolUse: {
          name: 'mcp__nixie__device_add_package',
          input: { name: 'ripple-count', version: '1.0.0' },
        },
      },
    ];
  }

  if (step === 'package') {
    return [
      listing,
      ...buildWidgetReplies(
        'Tides',
        '<script src="/rpc/device/packages/ripple-count@1.0.0/ripples.js"></script><p id="seen">Loading</p><script>function show() { nixie.data("https://tides.test/today").then((reply) => { document.getElementById("seen").textContent = "Tide " + JSON.parse(reply.body).high + " ripples " + window.rippleCount; }, (error) => { document.getElementById("seen").textContent = "Failed " + error.code; }); } show(); nixie.onData(show);</script>',
        { packages: ['ripple-count@1.0.0'], sources: [{ url: 'https://tides.test/today' }] },
      ),
    ];
  }

  if (step === 'place') {
    return [listing, buildInstanceReply('Tides', 'Bay', {}), buildRegionReply('pond', 'Bay')];
  }

  if (step === 'message') {
    return [
      {
        toolUse: {
          name: 'mcp__nixie__widget_send',
          input: { instance: 'Listener', data: { text: 'hello' } },
        },
      },
    ];
  }

  if (step === 'update') {
    return [
      listing,
      { toolUse: { name: 'mcp__nixie__widget_read', input: { instance: 'Note' } } },
      {
        toolUse: {
          name: 'mcp__nixie__widget_set_inputs',
          input: { instance: 'Note', inputs: { text: 'Dentist at 3' } },
        },
      },
    ];
  }

  if (step === 'save') {
    return [listing, buildSavedLayoutReply('mcp__nixie__device_layout_save')];
  }

  if (step === 'restore') {
    return [listing, buildSavedLayoutReply('mcp__nixie__device_layout_restore')];
  }

  if (step === 'change') {
    return [
      listing,
      {
        toolUse: {
          name: 'mcp__nixie__device_layout',
          input: (body: ScriptedBody) => ({
            device: getDeviceID(body, { kind: 'screen' }),
            columns: ['1fr', '1fr'],
            rows: ['1fr'],
            regions: [
              { name: 'note', column: 1, row: 1 },
              { name: 'garden', column: 2, row: 1, background: 'teal' },
            ],
          }),
        },
      },
      buildInstanceReply('Hall card', 'Garden', { text: 'Water the pots' }),
      buildRegionReply('garden', 'Garden'),
    ];
  }

  return [
    listing,
    {
      toolUse: {
        name: 'mcp__nixie__device_layout',
        input: (body: ScriptedBody) => ({
          device: getDeviceID(body, { kind: 'screen' }),
          columns: ['1fr', '2fr', '1fr'],
          rows: ['1fr'],
          regions: [
            { name: 'pond', column: 1, row: 1 },
            { name: 'note', column: 2, row: 1 },
            { name: 'clock', column: 3, row: 1 },
          ],
        }),
      },
    },
    ...buildWidgetReplies(
      'Hall card',
      '<output></output><script>function display(value){document.querySelector("output").textContent=value.clock?new Date().toLocaleTimeString():value.text} display(nixie.inputs); nixie.onInputsChanged(display); if(nixie.inputs.clock)setInterval(()=>display(nixie.inputs),1000);</script>',
    ),
    buildInstanceReply('Hall card', 'Pond', { text: 'Ripples' }),
    buildInstanceReply('Hall card', 'Note', { text: 'Bins go out tonight' }),
    buildInstanceReply('Hall card', 'Time', { clock: true }),
    buildRegionReply('pond', 'Pond', 1),
    buildRegionReply('note', 'Note'),
    buildRegionReply('clock', 'Time'),
  ];
}

function buildWidgetReplies(
  name: string,
  html: string,
  metadata: Record<string, unknown> = {},
): LayoutReply[] {
  return [
    {
      toolUse: {
        name: 'mcp__nixie__widget_write',
        input: { name, files: [{ path: 'index.html', body: html }], ...metadata },
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__widget_publish',
        input: (body: ScriptedBody) => {
          const text = JSON.stringify(body.messages ?? []).replaceAll(String.raw`\"`, '"');

          const revision =
            [...text.matchAll(/"revision"\s*:\s*"(?<revision>[a-z0-9]+)"/gu)].at(-1)?.groups?.[
              'revision'
            ] ?? '';

          return { widget: name, revision };
        },
      },
    },
  ];
}

function buildInstanceReply(
  widget: string,
  name: string,
  inputs: Record<string, unknown>,
): LayoutReply {
  return { toolUse: { name: 'mcp__nixie__widget_instantiate', input: { widget, name, inputs } } };
}

function buildRegionReply(region: string, instance: string, minutes?: number): LayoutReply {
  return {
    toolUse: {
      name: 'mcp__nixie__device_region',
      input: (body: ScriptedBody) => ({
        device: getDeviceID(body, { kind: 'screen' }),
        region,
        instance,
        ...(minutes === undefined ? {} : { minutes }),
      }),
    },
  };
}

function buildSavedLayoutReply(name: string): LayoutReply {
  return {
    toolUse: {
      name,
      input: (body: ScriptedBody) => ({
        device: getDeviceID(body, { kind: 'screen' }),
        name: 'evening',
      }),
    },
  };
}
