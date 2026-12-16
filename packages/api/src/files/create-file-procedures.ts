// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { apiImplementer } from '../api-implementer.ts';
import { PORT_SCHEMAS } from '../conversation/port-schemas.ts';
import type { LiveHub } from '../live/create-live-hub.ts';
import { readDone } from '../read-done.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';
import { pickServedType } from './pick-served-type.ts';
import { readForgottenIDs } from './read-forgotten-ids.ts';

// Each reads or forgets through the owner's client, so grants, scope and forgets apply and the API
// stores no bytes. Without the code feature, or the owner's grant for it, both answer UNAVAILABLE.
export function createFileProcedures(ports: APIPorts, hub: LiveHub) {
  return {
    read: apiImplementer.files.read.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const read = await ports.callAs(owner)('code.read-file', { file: options.input.file });

      if (read.kind === 'out-of-scope') {
        throw errors.UNAVAILABLE();
      }

      const value = PORT_SCHEMAS.readFile.parse(readDone(read, errors));

      if (value.kind === 'not-found') {
        throw errors.FILE_NOT_FOUND();
      }

      if (value.kind === 'damaged') {
        throw errors.FILE_DAMAGED({ data: { reason: value.message } });
      }

      return new File([Uint8Array.fromBase64(value.content)], value.name, {
        type: pickServedType(value.mediaType),
      });
    }),

    forgetRun: apiImplementer.files.forgetRun.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);
      const call = ports.callAs(owner);

      const before = await readForgottenIDs(call);
      const forgot = await call('code.forget', { run: options.input.run });

      if (forgot.kind === 'out-of-scope') {
        throw errors.UNAVAILABLE();
      }

      if (PORT_SCHEMAS.forgotRun.parse(readDone(forgot, errors)).kind === 'not-found') {
        throw errors.NOT_FOUND();
      }

      // The feature erases the messages that sent the run's files and names none of them, so the
      // messages newly forgotten are the ones open streams must drop.
      const after = await readForgottenIDs(call);

      for (const messageID of after.difference(before)) {
        hub.send({ kind: 'forgotten', messageID });
      }

      hub.send({ kind: 'changed', topics: ['activity'] });

      return { state: 'forgotten' };
    }),
  };
}
