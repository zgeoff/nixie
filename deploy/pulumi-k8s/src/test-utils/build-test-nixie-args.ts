import type { NixieArgs } from '../types';

export function buildTestNixieArgs(): NixieArgs {
  return {
    namespace: 'assistant',
    image:
      'ghcr.io/example/nixie:1.2.3@sha256:1111111111111111111111111111111111111111111111111111111111111111',
    config: 'models: {}\n',
    secretsFile: 'sops: {}\n',
    ageKey: 'AGE-SECRET-KEY-1EXAMPLE',
    definitions: {
      repository: 'example/assistant-definitions',
      ref: 'live',
      deployKey: 'an ssh key for tests',
    },
    storageClassName: 'local-retain',
    web: {
      image:
        'ghcr.io/example/nixie-web:1.2.3@sha256:2222222222222222222222222222222222222222222222222222222222222222',
    },
    backup: {
      image:
        'ghcr.io/example/backup:1.0.0@sha256:3333333333333333333333333333333333333333333333333333333333333333',
      pullSecret: 'registry-pull',
      script: '#!/bin/sh\necho backup\n',
      environment: { RESTIC_REPOSITORY: 's3:https://backups.example.test/assistant' },
    },
  };
}
