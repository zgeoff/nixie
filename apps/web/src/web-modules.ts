import { conversationModule } from './features/conversation/conversation-module.ts';
import { filesModule } from './features/files/files-module.ts';
import { memoryModule } from './features/memory/memory-module.tsx';
import { notebookModule } from './features/notebook/notebook-module.tsx';
import { remindersModule } from './features/reminders/reminders-module.ts';
import { rulesModule } from './features/rules/rules-module.tsx';
import { tasksModule } from './features/tasks/tasks-module.ts';
import type { WebModule } from './system/modules/types.ts';

// The content modules this build includes, in the order the bar lists them.
export const webModules: readonly WebModule[] = [
  conversationModule,
  filesModule,
  notebookModule,
  remindersModule,
  tasksModule,
  memoryModule,
  rulesModule,
];
