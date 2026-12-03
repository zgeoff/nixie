import type { ConnectionScope, PolicyCall } from '../types';

interface ScopedCall extends Pick<PolicyCall, 'tool' | 'args'> {
  readonly connections?: ConnectionScope | undefined;
}

// The caller's list allows each connector tool only some connections. A call whose connection is
// outside them, and a call that defines a job pinned to more, are out of scope. Null when the call
// is in scope.
export function findConnectionDenial(call: ScopedCall): string | null {
  const scope = call.connections;

  if (scope === undefined) {
    return null;
  }

  const connection = call.args['connection'];

  if (
    scope.allowed !== undefined &&
    typeof connection === 'string' &&
    !scope.allowed.includes(connection)
  ) {
    return `The connection ${connection} is not on this run's tool list for ${call.tool}. It may use: ${scope.allowed.join(', ')}.`;
  }

  const widened = scope.widened?.[0];

  return widened === undefined
    ? null
    : `This run's tool list does not allow ${widened.tool} the connection ${widened.connections.join(', ')}, so it cannot define a job that does.`;
}
