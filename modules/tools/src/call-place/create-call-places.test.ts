import { expect, test } from 'bun:test';
import { createCallPlaces } from './create-call-places';

test('it gives the tool uses of one response the same response key, and a later response another', async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  const turn = places.openGuestTurn();

  turn.noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_a' });
  turn.noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_b' });
  turn.noteToolUse({ responseID: 'msg_02', toolUseID: 'toolu_c' });

  const placed = await Promise.all(
    ['toolu_a', 'toolu_b', 'toolu_c'].map((toolUseID) =>
      places.readCallPlace({ toolUseID, meta: {} }, 1000),
    ),
  );

  expect(placed).toStrictEqual([
    { contextKey: 'session-a', response: expect.stringMatching(/:msg_01$/u) },
    { contextKey: 'session-a', response: placed[0]?.response ?? null },
    { contextKey: 'session-a', response: expect.stringMatching(/:msg_02$/u) },
  ]);
});

test('it waits for the frame of a call that reaches it first', async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  const turn = places.openGuestTurn();
  const reading = places.readCallPlace({ toolUseID: 'toolu_a', meta: {} }, 60_000);

  turn.noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_b' });
  turn.noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_a' });

  const late = await reading;
  const early = await places.readCallPlace({ toolUseID: 'toolu_b', meta: {} }, 0);

  expect(late).toStrictEqual({ contextKey: 'session-a', response: early.response });
});

test('it gives no response key to a call whose frame does not arrive in the wait, while other frames do', async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  const turn = places.openGuestTurn();
  const reading = places.readCallPlace({ toolUseID: 'toolu_a', meta: {} }, 20);

  turn.noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_b' });

  const placed = await reading;

  expect(placed).toStrictEqual({ contextKey: 'session-a', response: null });
});

test('it gives no response key to a call with no tool-use ID', async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  places.openGuestTurn().noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_a' });

  const placed = await places.readCallPlace({ toolUseID: null, meta: {} }, 1000);

  expect(placed).toStrictEqual({ contextKey: 'session-a', response: null });
});

test("it never finds an earlier guest turn's tool use for a call of a later turn", async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  const earlier = places.openGuestTurn();

  earlier.noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_a' });
  places.openGuestTurn();
  earlier.noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_a' });

  const placed = await places.readCallPlace({ toolUseID: 'toolu_a', meta: {} }, 20);

  expect(placed).toStrictEqual({ contextKey: 'session-a', response: null });
});

test('it ends the wait of a call with no response key when a later guest turn opens', async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  places.openGuestTurn();

  const reading = places.readCallPlace({ toolUseID: 'toolu_a', meta: {} }, 60_000);

  places.openGuestTurn().noteToolUse({ responseID: 'msg_09', toolUseID: 'toolu_a' });

  const placed = await reading;

  expect(placed).toStrictEqual({ contextKey: 'session-a', response: null });
});

test('it ends the wait of each call with no response key when the token stops', async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  places.openGuestTurn();

  const reading = places.readCallPlace({ toolUseID: 'toolu_a', meta: {} }, 60_000);

  places.close();

  const placed = await reading;

  expect(placed).toStrictEqual({ contextKey: 'session-a', response: null });
});

test('it takes no tool use from a guest turn opened before the token stopped', async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  const turn = places.openGuestTurn();

  places.close();
  turn.noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_a' });

  const placed = await places.readCallPlace({ toolUseID: 'toolu_a', meta: {} }, 60_000);

  expect(placed).toStrictEqual({ contextKey: 'session-a', response: null });
});

test('it takes no tool use from a guest turn opened after the token stopped', async () => {
  const places = createCallPlaces({
    keepsSession: true,
    sessionKey: 'session-a',
    runKey: 'conversation:7@1',
  });

  places.close();
  places.openGuestTurn().noteToolUse({ responseID: 'msg_01', toolUseID: 'toolu_a' });

  const placed = await places.readCallPlace({ toolUseID: 'toolu_a', meta: {} }, 60_000);

  expect(placed).toStrictEqual({ contextKey: 'session-a', response: null });
});

test('it changes the context key at each guest turn and each compaction on a harness that keeps no session', async () => {
  const places = createCallPlaces({
    keepsSession: false,
    sessionKey: null,
    runKey: 'worker-run-1',
  });

  const call = { toolUseID: null, meta: {} };
  const turn = places.openGuestTurn();

  const opened = await places.readCallPlace(call, 0);

  turn.noteContextReset();

  const compacted = await places.readCallPlace(call, 0);

  places.openGuestTurn();

  const next = await places.readCallPlace(call, 0);

  const keys = [opened.contextKey, compacted.contextKey, next.contextKey];

  expect(new Set(keys).size).toBe(3);
  expect(keys).toSatisfyAll((key: string) => key.startsWith('worker-run-1:'));
});
