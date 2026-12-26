import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { actionsField } from '../../inputs/actions-field.ts';
import { briefField } from '../../inputs/brief-field.ts';
import { modelField } from '../../inputs/model-field.ts';
import { nameField } from '../../inputs/name-field.ts';
import { namesField } from '../../inputs/names-field.ts';
import { placesField } from '../../inputs/places-field.ts';
import { reportMode } from '../state/stored-definition.ts';

const contextField = z.strictObject({
  persona: z.boolean().exactOptional(),
  memory: z.boolean().exactOptional(),
});

export const createTaskInput = z.strictObject({
  name: nameField.describe(
    'A short label, up to 120 characters, such as "Compare kettles". Use a new name for new work while the task is open.',
  ),
  brief: briefField.describe(
    'Put the goal on the first line. Include everything needed for the work, since the task sees nothing else of the conversation.',
  ),
  ongoing: z
    .boolean()
    .exactOptional()
    .describe(
      'true for a task that keeps what it learned from one run to the next, such as one that compares this week with the last. It stays open after its report until you stop it with tasks_stop. Leave it out for a task that starts fresh each time and ends when its work does.',
    ),
  when: field
    .trigger()
    .exactOptional()
    .describe(
      'What starts the task, each time it happens. Leave it out to start now, or to have an ongoing task wait for your first message.',
    ),
  actions: actionsField
    .exactOptional()
    .describe(
      'The only things the task may use: a tool by its name, or an area for all of its tools, such as "notebook". An outside server is an area too, so "garden" gives all its tools and "garden.dig" only that one. Name each trigger it may wait for here too, apart from times, which it always may. A task that reads your memory gets the tools that read it by itself, and needs those that change it named here. [] is none. Leave it out for all available task tools in the conversation, or your own tools if you are a task. Name tasks_create and tasks_stop explicitly to pass them on.',
    ),
  places: placesField
    .exactOptional()
    .describe(
      'Where its tools may send or change something, each as a kind and a place, such as "address sam@shop.example", or "address @known" for everybody {{ owner.name }} marked known. Sending to a place that you leave out asks {{ owner.name }} each time, unless a rule allows it.',
    ),
  context: contextField
    .exactOptional()
    .describe(
      'By default the task reads the persona and pinned memory available to you. Set persona or memory to false to leave that out. For a cold read of a skill or a document, set both to false, so the task reads it with nothing you know.',
    ),
  report: reportMode
    .exactOptional()
    .describe(
      'What its report does: wake gives you a turn for it, next-turn waits for your next turn, and none keeps it with the task, where tasks_runs shows it. Leave it out for next-turn with a when, and wake without one. You always hear when a start on a trigger fails.',
    ),
  model: modelField
    .exactOptional()
    .describe(
      "The name of one of {{ owner.name }}'s models for tasks. Leave it out for the usual one.",
    ),
  skills: namesField
    .exactOptional()
    .describe('The skills the task may use, by name. Leave it out for none.'),
  accounts: namesField
    .exactOptional()
    .describe(
      'The only connected accounts the task may use, by name. Leave it out for those you may use now. One connected later is not among them.',
    ),
  ownNotes: z
    .literal(true)
    .exactOptional()
    .describe(
      'true lets a task with a when write your own notes about yourself. It asks {{ owner.name }} once, now.',
    ),
});

export type CreateTaskInput = z.infer<typeof createTaskInput>;
