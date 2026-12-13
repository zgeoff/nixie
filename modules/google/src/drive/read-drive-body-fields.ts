import type { JSONObject, Log } from '@heynixie/log/records';
import type { BodyFields, BodyFieldsRequest } from '@heynixie/policy/action';
import { driveToolNames } from './drive-tool-names';
import { readDriveCard } from './read-drive-card';

// The extra card fields of a Drive write: the whole text, and the name. A create's card comes from
// the call's input. A change's card also shows the name of the file as `prepare` read it, which the
// call's record seals, so a forget of the record leaves the card unreadable.
export async function readDriveBodyFields(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  request: BodyFieldsRequest,
): Promise<BodyFields> {
  if (request.tool === driveToolNames.create) {
    const name = readText(request.input, 'name');
    const type = readText(request.input, 'as');

    return {
      status: 'fields',
      fields: { name, type, text: readText(request.input, 'text') },
      sentence: `Create "${name}" in Drive`,
      approveLabel: 'Create file',
    };
  }

  if (request.tool !== driveToolNames.change && request.tool !== driveToolNames.trash) {
    return { status: 'none' };
  }

  const card = await readDriveCard(log, request.callSequence);

  if (card === null) {
    return { status: 'unreadable' };
  }

  const name = card['name'] ?? '';

  if (request.tool === driveToolNames.trash) {
    return {
      status: 'fields',
      fields: {
        name,
        file: card['file'] ?? '',
        account: card['account'] ?? '',
        type: card['type'] ?? '',
        version: card['version'] ?? '',
      },
      sentence: `Move "${name}" to Drive trash. Google permanently deletes files after 30 days in trash.`,
      approveLabel: 'Move to trash',
    };
  }

  const rename = card['rename'] ?? '';

  return {
    status: 'fields',
    fields: {
      name,
      ...(rename === '' ? {} : { rename }),
      text: readText(request.input, 'text'),
    },
    sentence: `Replace the content of "${name}"`,
    approveLabel: 'Replace content',
  };
}

function readText(input: JSONObject, key: string): string {
  const value = input[key];

  return typeof value === 'string' ? value : '';
}
