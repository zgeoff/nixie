import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { actionsField } from '../../inputs/actions-field.ts';
import { briefField } from '../../inputs/brief-field.ts';
import { changeLimitsField } from '../../inputs/limits-field.ts';
import { modelField } from '../../inputs/model-field.ts';
import { namesField } from '../../inputs/names-field.ts';
import { placesField } from '../../inputs/places-field.ts';
import { taskIDField } from '../../inputs/task-id-field.ts';
import { reportMode } from '../state/stored-definition.ts';

export const changeTaskInput = z.strictObject({
  taskID: taskIDField,
  brief: briefField
    .exactOptional()
    .describe('The whole new brief, which takes the place of the old one.'),
  when: field
    .trigger()
    .nullable()
    .exactOptional()
    .describe('What starts the task from now on. null takes its trigger away.'),
  actions: actionsField
    .nullable()
    .exactOptional()
    .describe(
      'The whole new list of tools, areas and triggers. null gives everything a task may use, which only a task that starts once and now can have.',
    ),
  places: placesField
    .exactOptional()
    .describe(
      'The whole new list of places that its tools may send to or change, as in tasks_create.',
    ),
  context: z
    .strictObject({ persona: z.boolean().exactOptional(), memory: z.boolean().exactOptional() })
    .exactOptional()
    .describe('Whether the task reads your persona and the pinned memory.'),
  limits: changeLimitsField.exactOptional(),
  report: reportMode
    .exactOptional()
    .describe('What its report does: wake, next-turn or none, as in tasks_create.'),
  model: modelField
    .nullable()
    .exactOptional()
    .describe("The name of one of {{ owner.name }}'s models for tasks. null is the usual one."),
  skills: namesField
    .nullable()
    .exactOptional()
    .describe('The whole new list of skills, by name. null gives every skill.'),
  accounts: namesField
    .exactOptional()
    .describe('The whole new list of connected accounts, by name.'),
  ownNotes: z
    .boolean()
    .exactOptional()
    .describe('Whether a task with a when may write your own notes about yourself.'),
});

export type ChangeTaskInput = z.infer<typeof changeTaskInput>;
