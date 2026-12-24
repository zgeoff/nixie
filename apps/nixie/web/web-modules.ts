import type { WebModule } from '@heynixie/web';
import {
  conversationModule,
  devicesModule,
  filesModule,
  memoryModule,
  modelsModule,
  notebookModule,
  placesModule,
  remindersModule,
  rulesModule,
  tasksModule,
  textsModule,
  vaultModule,
} from '@heynixie/web/modules';

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule[] = [
  conversationModule,
  devicesModule,
  filesModule,
  notebookModule,
  remindersModule,
  tasksModule,
  memoryModule,
  rulesModule,
  placesModule,
  textsModule,
  modelsModule,
  vaultModule,
];
