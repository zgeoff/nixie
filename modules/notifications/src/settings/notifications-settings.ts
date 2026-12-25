import { settingsFor } from '@heynixie/settings';
import type { NotificationsTables, NotificationsValues } from '../types.ts';
import { notificationsValuesSchema } from './notifications-values-schema.ts';

const defaults: NotificationsValues = { quietHours: null };

export const notificationsSettings = settingsFor<NotificationsTables>()({
  owner: 'notifications',
  type: 'settings',
  schema: notificationsValuesSchema,
  defaults,
});
