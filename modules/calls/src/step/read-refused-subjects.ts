import type { ToolSurface } from '@heynixie/agent';
import { collectMarkedValues } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ToolRequest } from '../types.ts';
import type { CallStep } from './types.ts';

const subjectRef = z.object({ type: z.string(), id: z.string() });

// The subjects that the refusal of a tool names, whose words it may quote. The outcome of a refused
// tool gives no sources of its own.
export async function readRefusedSubjects(
  step: Pick<CallStep, 'capability' | 'findAction'>,
  tools: Pick<ToolSurface, 'findOperationName'>,
  request: Pick<ToolRequest, 'id' | 'name'>,
): Promise<readonly SubjectRef[]> {
  const operation = tools.findOperationName(request.name);

  if (operation === null) {
    return [];
  }

  const result = await step.findAction(request.id, operation);

  const schema = step.capability.findListing(operation)?.refusal ?? null;

  if (result?.kind !== 'refused' || schema === null) {
    return [];
  }

  return collectMarkedValues(schema, result.refusal).flatMap((marked) =>
    match(marked.mark)
      .returnType<readonly SubjectRef[]>()
      .with({ kind: 'id' }, (mark) =>
        typeof marked.value === 'string' ? [{ type: mark.subjectType, id: marked.value }] : [],
      )
      .with({ kind: 'subject' }, () => {
        const subject = subjectRef.safeParse(marked.value);

        return subject.success ? [subject.data] : [];
      })
      .otherwise(() => []),
  );
}
