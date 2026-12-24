import type { SubjectRef } from '@heynixie/kernel';
import { INSTANCE_KINDS, INSTANCE_TYPE, WIDGET_TYPE } from '../constants.ts';
import type { InstanceWords } from '../events/constants.ts';
import type { ScreensWrite } from '../types.ts';

export interface InstanceWrite extends InstanceWords {
  // null makes one
  readonly instanceID: string | null;
  readonly widgetID: string;
}

// Writes the name and the inputs of an instance, which go when its widget is forgotten.
export async function writeInstance(tx: ScreensWrite, write: InstanceWrite): Promise<SubjectRef> {
  const subject =
    write.instanceID === null
      ? tx.newSubject(INSTANCE_TYPE)
      : ({ type: INSTANCE_TYPE, id: write.instanceID } as const);

  await tx.append({
    kind: INSTANCE_KINDS.changed,
    subject,
    references: [{ role: 'copies', target: { type: WIDGET_TYPE, id: write.widgetID } }],
    clear: { widgetID: write.widgetID },
    payload: { name: write.name, inputs: write.inputs },
  });

  return subject;
}
