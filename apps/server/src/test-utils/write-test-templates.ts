import { startWriter } from '@heynixie/log/storage';
import { createMigratedTemplate } from '@heynixie/log/test-utils';
import { readTestTemplate } from '@heynixie/testing';

// The unit run starts its workers after this, so no test waits for the build or its lock.
export async function writeTestTemplates(): Promise<void> {
  await createMigratedTemplate({ createTemplate: readTestTemplate, startWriter });
}

if (import.meta.main) {
  await writeTestTemplates();
}
