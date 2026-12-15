import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { refuseFeature } from '../utils/require-feature';

// The answers of the device procedures while the devices feature is off: each one checks the
// session, then refuses. The devices module supplies the procedures of a nixie that has it on.
export function createDevicesOffProcedures(context: APIContext) {
  return {
    listWidgets: apiImplementer.devices.listWidgets.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),
    readWidget: apiImplementer.devices.readWidget.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),
    readWidgetSource: apiImplementer.devices.readWidgetSource.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),
    listRetiredWidgets: apiImplementer.devices.listRetiredWidgets.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),
    forgetWidget: apiImplementer.devices.forgetWidget.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),
    list: apiImplementer.devices.list.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),

    register: apiImplementer.devices.register.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),

    resize: apiImplementer.devices.resize.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),

    pageStatus: apiImplementer.devices.pageStatus.handler(async (options) => {
      await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
        'passive',
      );

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),

    pageError: apiImplementer.devices.pageError.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),

    pageEvent: apiImplementer.devices.pageEvent.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),

    pageData: apiImplementer.devices.pageData.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),

    // The device page asks this first, with or without a session, so it answers before the session
    // check: the page then shows the feature-off page instead of an enrolment form that no code
    // can fill.
    setCapability: apiImplementer.devices.setCapability.handler((options) => {
      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),

    readImage: apiImplementer.devices.readImage.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('devices', options.errors.FEATURE_OFF);
    }),
  };
}
