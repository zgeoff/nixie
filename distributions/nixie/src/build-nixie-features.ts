import { conversation } from '@heynixie/conversation';
import type { OperationsOf, Policy } from '@heynixie/core';
import { notebook } from '@heynixie/notebook';
import { reminders } from '@heynixie/reminders';
import { scheduling, timers } from '@heynixie/scheduling';

// The one file that decides which features this distribution runs. Leaving a feature out means
// deleting its import, its line below, its grants and its policy rules here, and nothing else.
export function buildNixieFeatures() {
  const inbox = conversation();
  const reminding = reminders({ timers, deliver: inbox.receiveFrom('reminders') });

  return [
    inbox,
    reminding,
    scheduling({ handlers: { reminders: reminding.onDue } }),
    notebook(),
  ] as const;
}

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

export type NixieOperations = OperationsOf<NixieFeatures>;

// The operations each role's client may name; any other is out of scope. Only the owner may forget
// a reminder or a message. The assistant owns the notebook and may forget its own notes. Frozen, so
// no caller can widen a grant at run time.
export const nixieGrants = Object.freeze({
  owner: Object.freeze([
    'conversation.post',
    'conversation.read',
    'conversation.forget',
    'reminders.set',
    'reminders.list',
    'reminders.reschedule',
    'reminders.cancel',
    'reminders.forget',
    'notebook.write',
    'notebook.edit',
    'notebook.read',
    'notebook.list',
    'notebook.find',
    'notebook.versions',
    'notebook.link',
    'notebook.retire',
    'notebook.forget',
  ] as const),
  assistant: Object.freeze([
    'conversation.post',
    'conversation.read',
    'reminders.set',
    'reminders.list',
    'reminders.reschedule',
    'reminders.cancel',
    'notebook.write',
    'notebook.edit',
    'notebook.read',
    'notebook.list',
    'notebook.find',
    'notebook.versions',
    'notebook.link',
    'notebook.retire',
    'notebook.forget',
  ] as const),
}) satisfies Readonly<Record<'owner' | 'assistant', readonly (keyof NixieOperations & string)[]>>;

export type NixieGrant = (typeof nixieGrants)[keyof typeof nixieGrants][number];

const allow = { kind: 'allow' } as const;

// The grants decide who may call what, so the standard policy allows every granted call. A caller
// that wants holds passes its own policy to startNixie.
export const nixiePolicy: Policy<NixieOperations> = {
  'conversation.post': () => allow,
  'conversation.read': () => allow,
  'conversation.forget': () => allow,
  'reminders.set': () => allow,
  'reminders.reschedule': () => allow,
  'reminders.list': () => allow,
  'reminders.cancel': () => allow,
  'reminders.forget': () => allow,
  'notebook.write': () => allow,
  'notebook.edit': () => allow,
  'notebook.read': () => allow,
  'notebook.list': () => allow,
  'notebook.find': () => allow,
  'notebook.versions': () => allow,
  'notebook.link': () => allow,
  'notebook.retire': () => allow,
  'notebook.forget': () => allow,
};
