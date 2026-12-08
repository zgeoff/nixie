import type { AnyRouter } from '@orpc/server';
import { walkProcedureContractsSync } from '@orpc/server';

// The path of each procedure of a router that holds one middleware more than once, which oRPC
// would run once for each time.
export function collectRepeatedMiddleware(router: AnyRouter): string[] {
  const repeated: string[] = [];

  walkProcedureContractsSync(router, (procedure, path) => {
    const definition = procedure['~orpc'];

    if (!('orderedMiddlewares' in definition)) {
      return;
    }

    const middlewares = definition.orderedMiddlewares.map((ordered) => ordered.middleware);

    if (new Set(middlewares).size !== middlewares.length) {
      repeated.push(path.join('.'));
    }
  });

  return repeated;
}
