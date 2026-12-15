import type { Log } from '@heynixie/log/records';
import type { BodyFields, BodyFieldsRequest } from '@heynixie/policy/action';
import type { BodyFieldReader } from '../types';
import { readForgetBodyFields } from './read-forget-body-fields';
import { readImageBodyFields } from './read-image-body-fields';
import { readRetopicBodyFields } from './read-retopic-body-fields';
import { readScreenBodyFields } from './read-screen-body-fields';

// The extra card fields of an action: the tool that owns the call answers, and a tool with none
// answers none.
export async function readActionBodyFields(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  request: BodyFieldsRequest,
  defaultZone: string,
  readers: readonly BodyFieldReader[],
): Promise<BodyFields> {
  for (const readBodyFields of readers) {
    const fields = await readBodyFields(log, request, defaultZone);

    if (fields.status !== 'none') {
      return fields;
    }
  }

  const forget = await readForgetBodyFields(log, request);

  if (forget.status !== 'none') {
    return forget;
  }

  const retopic = await readRetopicBodyFields(log, request);

  if (retopic.status !== 'none') {
    return retopic;
  }

  const image = await readImageBodyFields(log, request);

  return image.status === 'none' ? readScreenBodyFields(log, request) : image;
}
