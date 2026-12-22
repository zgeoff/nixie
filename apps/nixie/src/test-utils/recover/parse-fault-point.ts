import { isOneOf } from '@zgeoff/std';
import invariant from 'tiny-invariant';

const FAULT_MOMENTS = ['before-commit', 'after-commit'] as const;

export interface FaultPoint {
  // as NIXIE_FAULT_POINT spells it
  readonly name: string;
  readonly moment: (typeof FAULT_MOMENTS)[number];

  // the kind of an event that the transaction appends, such as conversation.posted
  readonly eventKind: string;
}

export function parseFaultPoint(name: string): FaultPoint {
  const [moment = '', eventKind = '', ...rest] = name.split(':');

  invariant(
    isOneOf(moment, FAULT_MOMENTS) && eventKind !== '' && rest.length === 0,
    `no fault point is named ${name}: write before-commit or after-commit, a colon and an event kind`,
  );

  return { name, moment, eventKind };
}
