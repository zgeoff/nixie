import { expect, test } from 'bun:test';
import { startSealingHost } from './start-sealing-host.ts';

test('it seals a password of the shed, and starts again with nothing that opens it', async () => {
  const shed = await startSealingHost();

  const key = { keyID: 'key-1', key: new Uint8Array(32).fill(7) };

  const kept = await shed.write((tx) =>
    shed.passwords.put(tx, { value: 'sow-deep-at-dawn', label: 'door' }, key),
  );

  const keyID = await shed.readKeyID(kept.ref);
  const plain = await shed.restartWithoutKeyHolder();
  const shown = await plain.capability().actByName('secrets.reveal', { ref: kept.ref });

  expect({ keyID, shown: shown.kind }).toStrictEqual({ keyID: 'key-1', shown: 'refused' });
});
