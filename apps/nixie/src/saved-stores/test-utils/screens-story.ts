import { encodeTestPicture } from '@heynixie/files/test-utils';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS } from './constants.ts';
import { enrolStoryDevice } from './enrol-story-device.ts';
import type { StoryNixie, StoryPart } from './types.ts';

const saved = z.object({ layoutID: z.string() });

// Two of your browsers with a screen each. One shows words, a picture, and a layout of widgets whose
// tap comes back. The other is signed out, which takes its screen away.
export const SCREENS_STORY: StoryPart = {
  feature: 'screens',
  write: async (nixie) => {
    const desk = await openScreen(nixie, 'desk');
    const shed = await openScreen(nixie, 'shed');

    const screenID = desk.screenID;
    const page = nixie.followScreen(desk.sessionID, screenID);

    const picture = await encodeTestPicture({ width: 8, height: 6 }, 'png');

    const photoID = await nixie.upload({
      name: 'pond.png',
      mediaType: 'image/png',
      bytes: picture,
    });

    await nixie.act('conversation.post', { text: 'Put this on the wall', files: [photoID] });
    await nixie.act('screens.show', { screenID, markdown: '# Water the ferns', minutes: 5 });
    await nixie.act('screens.show', { screenID, fileID: photoID, fit: 'fill' });
    await nixie.act('screens.set-idle', { screenID, blocks: [{ markdown: 'Good morning' }] });

    const lampID = await writeWidget(nixie, 'Lamp', { events: { pressed: {} } });
    const tideID = await writeWidget(nixie, 'Tides', {});
    const lamp = await addInstance(nixie, lampID, 'Hall lamp');
    const tide = await addInstance(nixie, tideID, 'Tides at the pier');

    await nixie.act('screens.edit-widget', {
      widgetID: tideID,
      revision: 1,
      changes: [{ put: { path: 'notes.txt', text: 'The pier, not the harbour.' } }],
    });

    await nixie.act('screens.publish-widget', { widgetID: tideID, revision: 2 });
    await nixie.act('screens.set-inputs', { instanceID: lamp, name: 'Porch lamp' });

    await nixie.act('screens.set-layout', {
      screenID,
      columns: ['1fr', '1fr'],
      rows: ['1fr'],
      regions: [
        { region: 'left', column: 1, row: 1 },
        { region: 'right', column: 2, row: 1, background: '#103020' },
      ],
    });

    await nixie.act('screens.place', { screenID, region: 'left', instanceID: lamp });
    await nixie.act('screens.place', { screenID, region: 'right', instanceID: tide });

    const layout = await nixie.act('screens.save-layout', { screenID, name: 'Mornings' });
    const spare = await nixie.act('screens.save-layout', { screenID, name: 'Evenings' });

    await nixie.act('screens.place', { screenID, region: 'right', instanceID: null });

    await nixie.act('screens.restore-layout', {
      screenID,
      layoutID: saved.parse(layout).layoutID,
    });

    await nixie.act('screens.remove-layout', { layoutID: saved.parse(spare).layoutID });

    const shownID = await page.readShownID('left');

    await nixie.actOn(desk.sessionID, 'screens.tap', {
      shownID,
      region: 'left',
      name: 'pressed',
      wantsWake: false,
    });

    const harbour = await addInstance(nixie, tideID, 'Tides at the harbour');

    await nixie.act('screens.retire', { instanceID: harbour });
    await nixie.act('screens.restore', { instanceID: harbour });
    await nixie.actOn(desk.sessionID, 'screens.switch', { isOn: false });

    // A closed screen counts as gone a while after its tab, and after nixie's own start.
    await nixie.runWorker('screens.disconnect');

    page.close();
    nixie.advance(HOUR_MS);

    await nixie.runWorker('screens.disconnect');
    await nixie.act('devices.revoke', { sessionID: shed.sessionID });

    const fernID = await writeWidget(nixie, 'Ferns', {});

    await nixie.act('screens.retire', { widgetID: fernID });
    await nixie.act('screens.restore', { widgetID: fernID });
    await nixie.act('screens.retire', { widgetID: fernID });

    const goneID = await writeWidget(nixie, 'Moss', {});

    await nixie.act('screens.retire', { widgetID: goneID });
    await nixie.act('screens.forget-widget', { widgetID: goneID, name: 'Moss', instanceIDs: [] });

    nixie.addRead({ operation: 'screens.read-widget', input: { widgetID: tideID } });
    nixie.addRead({ operation: 'screens.read-widget', input: { widgetID: tideID, history: true } });
    nixie.addRead({ operation: 'screens.read-widget', input: { instanceID: lamp } });
  },
  reads: [
    { operation: 'screens.list', input: {} },
    { operation: 'screens.list-widgets', input: {} },
  ],
};

const viewed = z.object({ screenID: z.string() });

async function openScreen(nixie: StoryNixie, deviceName: string) {
  const code = await nixie.actAs('host', 'devices.issue-operator-code', {});

  const device = await enrolStoryDevice(
    nixie,
    { clientActionID: `enrol-${deviceName}`, deviceName },
    code,
  );

  const view = await nixie.actOn(device.sessionID, 'screens.view', {});

  return { sessionID: device.sessionID, screenID: viewed.parse(view).screenID };
}

const drafted = z.object({ widgetID: z.string() });
const LAMP_PAGE = '<button onclick="nixie.send(\'pressed\')">Lamp</button>';

async function writeWidget(nixie: StoryNixie, name: string, manifest: JsonObject): Promise<string> {
  const draft = await nixie.act('screens.write-widget', {
    name,
    manifest,
    put: [{ path: 'index.html', text: LAMP_PAGE }],
  });

  const widgetID = drafted.parse(draft).widgetID;

  await nixie.act('screens.publish-widget', { widgetID, revision: 1 });

  return widgetID;
}

const added = z.object({ instanceID: z.string() });

async function addInstance(nixie: StoryNixie, widgetID: string, name: string): Promise<string> {
  const instance = await nixie.act('screens.add-instance', { widgetID, name, inputs: {} });

  return added.parse(instance).instanceID;
}
