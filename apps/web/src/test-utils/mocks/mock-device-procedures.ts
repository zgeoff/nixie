import { deviceStore } from './device-store';
// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { mockImplementer } from './mock-implementer';
import { readMockFeatures } from './read-mock-features';
import { requireMockSession } from './require-mock-session';
import { store } from './store';

const os = mockImplementer;

// a 1 by 1 pixel PNG
const pixelPNG = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
);

// the images that no device shows, which readImage refuses: this one and each ID that starts with it
export const missingImage = 'missing-image';

// an image that downloads but holds no picture, so a browser cannot decode it
export const brokenImage = 'broken-image';

export const mockDeviceProcedures = {
  listWidgets: os.devices.listWidgets.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const names = new Map(
      deviceStore.widgetVersions.map((row) => [row.detail.widget, row.detail.name]),
    );

    return { widgets: Array.from(names, ([widget, name]) => ({ widget, name })) };
  }),
  readWidget: os.devices.readWidget.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const version = deviceStore.widgetVersions.find(
      (row) =>
        row.detail.widget === options.input.widget &&
        row.detail.revision ===
          (options.input.revision ?? row.detail.published ?? row.detail.draft),
    );

    if (!version) {
      throw options.errors.STALE();
    }

    return version.detail;
  }),
  readWidgetSource: os.devices.readWidgetSource.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const version = deviceStore.widgetVersions.find(
      (row) =>
        row.detail.widget === options.input.widget &&
        row.detail.revision === options.input.revision,
    );

    const body = version?.source[options.input.path];

    if (typeof body !== 'string') {
      throw options.errors.STALE();
    }

    return { body };
  }),
  listRetiredWidgets: os.devices.listRetiredWidgets.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    return { widgets: deviceStore.retiredWidgets.all() };
  }),
  forgetWidget: os.devices.forgetWidget.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const preview = options.input.preview;

    const row = deviceStore.retiredWidgets.findFirst((query) =>
      query.where({ widget: preview.widget }),
    );

    if (
      !row ||
      row.name !== preview.name ||
      row.instances.length !== preview.instances.length ||
      row.instances.some(
        (item, index) =>
          item.instance !== preview.instances[index]?.instance ||
          item.name !== preview.instances[index]?.name,
      )
    ) {
      throw options.errors.STALE();
    }

    deviceStore.retiredWidgets.delete(row);

    return { status: 'started' as const };
  }),
  list: os.devices.list.handler((options) => {
    const current = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);
    const sessions = store.sessions.findMany((query) => query.where({ revokedAt: null }));

    return {
      devices: sessions
        .filter((session) => deviceStore.hasDevice(session.sessionID))
        .map((session) => {
          const screen = deviceStore.screenSessions.findFirst((query) =>
            query.where({ sessionID: session.sessionID }),
          );

          return {
            deviceID: session.deviceID,
            name: session.deviceName,
            deviceKind: screen === undefined ? ('client' as const) : ('screen' as const),
            sessionID: session.sessionID,
            current: current.sessionID === session.sessionID,
          };
        }),
    };
  }),

  register: os.devices.register.handler((options) => {
    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    deviceStore.sessionsWithoutDevice.delete((query) =>
      query.where({ sessionID: session.sessionID }),
    );

    return { deviceID: session.deviceID };
  }),

  resize: os.devices.resize.handler(async (options) => {
    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    if (!deviceStore.hasDevice(session.sessionID)) {
      throw options.errors.NOT_A_DEVICE();
    }

    await deviceStore.resizes.create({
      width: options.input.width,
      height: options.input.height,
      pixelRatio: options.input.pixelRatio,
      timeZone: options.input.timeZone ?? null,
      theme: options.input.theme ?? null,
    });

    return {};
  }),

  pageStatus: os.devices.pageStatus.handler((options) => {
    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    if (!deviceStore.hasDevice(session.sessionID)) {
      throw options.errors.NOT_A_DEVICE();
    }

    deviceStore.pageStatuses.push(options.input);

    return {};
  }),

  pageError: os.devices.pageError.handler(async (options) => {
    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    if (!deviceStore.hasDevice(session.sessionID)) {
      throw options.errors.NOT_A_DEVICE();
    }

    await deviceStore.pageErrors.create(options.input);

    return {};
  }),

  pageEvent: os.devices.pageEvent.handler(async (options) => {
    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    if (!deviceStore.hasDevice(session.sessionID)) {
      throw options.errors.NOT_A_DEVICE();
    }

    await deviceStore.pageEvents.create({
      region: options.input.region,
      shown: options.input.shown,
      name: options.input.name,
      data: options.input.data ?? null,
      wake: options.input.wake,
    });

    return {};
  }),

  pageData: os.devices.pageData.handler((options) => {
    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    if (!deviceStore.hasDevice(session.sessionID)) {
      throw options.errors.NOT_A_DEVICE();
    }

    throw options.errors.NOT_DECLARED();
  }),

  setCapability: os.devices.setCapability.handler(async (options) => {
    if (!readMockFeatures().includes('devices')) {
      throw options.errors.FEATURE_OFF({ data: { feature: 'devices' } });
    }

    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    if (!deviceStore.hasDevice(session.sessionID)) {
      throw options.errors.NOT_A_DEVICE();
    }

    const isOn = options.input.isOn;

    if (isOn === undefined) {
      return {
        screen: deviceStore.readScreen(session.sessionID) ? ('on' as const) : ('off' as const),
      };
    }

    deviceStore.screenSwitches.delete((query) => query.where({ sessionID: session.sessionID }));

    await deviceStore.screenSwitches.create({ sessionID: session.sessionID, isOn });

    return { screen: isOn ? ('on' as const) : ('off' as const) };
  }),

  readImage: os.devices.readImage.handler((options) => {
    const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    if (!deviceStore.hasDevice(session.sessionID)) {
      throw options.errors.NOT_A_DEVICE();
    }

    if (options.input.image.startsWith(missingImage)) {
      throw options.errors.NOT_SHOWN();
    }

    if (options.input.image === brokenImage) {
      return new File([new Uint8Array([1, 2, 3])], 'image', { type: 'image/png' });
    }

    return new File([pixelPNG], 'image', { type: 'image/png' });
  }),
};
