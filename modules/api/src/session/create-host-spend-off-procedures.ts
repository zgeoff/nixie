// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { hostImplementer } from '../host/host-implementer';

// The answers of the host's spending procedures while the spend feature is off: the config sets no
// spendStop.
export function createHostSpendOffProcedures() {
  return {
    raise: hostImplementer.spend.raise.handler((options) => {
      throw options.errors.SPEND_NOT_CONFIGURED();
    }),
  };
}
