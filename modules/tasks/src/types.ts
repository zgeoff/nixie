import type { SettingsTables } from '@heynixie/settings';

export type TasksTables = SettingsTables<'tasks', 'settings'>;

export interface TasksScope {
  readonly name: 'tasks';
  readonly tables: TasksTables;
  readonly subjects: 'tasks.task' | 'tasks.run' | 'tasks.settings';
}
