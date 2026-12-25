import { expectTypeOf, test } from 'bun:test';
import type { TransportImplementer } from './create-transport-implementer.ts';
import type { RequestSession } from './types.ts';

test('#createTransportImplementer builds enrol alone for somebody signed out', () => {
  expectTypeOf<TransportImplementer['forSession']['session']>().not.toHaveProperty('enrol');
  expectTypeOf<TransportImplementer>().not.toHaveProperty('session');
  expectTypeOf<TransportImplementer>().not.toHaveProperty('operations');
  expectTypeOf<TransportImplementer>().not.toHaveProperty('live');
});

test('#createTransportImplementer gives a handler the session that was checked', () => {
  type FindHandler = Parameters<
    TransportImplementer['forSession']['operations']['find']['handler']
  >[0];

  type FindContext = Parameters<FindHandler>[0]['context'];

  expectTypeOf<FindContext['session']>().toEqualTypeOf<RequestSession>();
});
