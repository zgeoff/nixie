import { expect, test } from 'bun:test';
import { buildReleaseManifest } from './build-release-manifest';

test('it names each image by its version tag and digest', () => {
  expect(
    buildReleaseManifest({
      version: '0.9.0',
      commit: '4f1c2b7e9a0d3c5b6e8f1a2c4d6e8f0a1b3c5d7e',
      images: {
        server: `ghcr.io/example/nixie@sha256:${'a'.repeat(64)}`,
        web: `ghcr.io/example/nixie-web@sha256:${'b'.repeat(64)}`,
        backup: `ghcr.io/example/nixie-backup@sha256:${'e'.repeat(64)}`,
      },
      sandboxImages: {
        conversation: `ghcr.io/example/nixie-conversation@sha256:${'c'.repeat(64)}`,
        fetch: `ghcr.io/example/nixie-fetch@sha256:${'d'.repeat(64)}`,
        code: `ghcr.io/example/nixie-code@sha256:${'f'.repeat(64)}`,
        codex: `ghcr.io/example/nixie-codex@sha256:${'e'.repeat(64)}`,
        computer: `ghcr.io/example/nixie-computer@sha256:${'a'.repeat(64)}`,
        render: `ghcr.io/example/nixie-render@sha256:${'b'.repeat(64)}`,
        loop: `ghcr.io/example/nixie-loop@sha256:${'9'.repeat(64)}`,
      },
      migrations: { since: 'v0.8.2', added: [], readableByReleaseBefore: true },
      configSchema: { since: 'v0.8.2', breaking: ['server.port: changes type to "string"'] },
    }),
  ).toMatchInlineSnapshot(`
    {
      "commit": "4f1c2b7e9a0d3c5b6e8f1a2c4d6e8f0a1b3c5d7e",
      "configSchema": {
        "asset": "config.schema.json",
        "breaking": [
          "server.port: changes type to "string"",
        ],
        "since": "v0.8.2",
      },
      "format": 1,
      "images": {
        "backup": "ghcr.io/example/nixie-backup:0.9.0@sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
        "server": "ghcr.io/example/nixie:0.9.0@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "web": "ghcr.io/example/nixie-web:0.9.0@sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      },
      "migrations": {
        "added": [],
        "readableByReleaseBefore": true,
        "since": "v0.8.2",
      },
      "sandboxImages": {
        "code": "ghcr.io/example/nixie-code:0.9.0@sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
        "codex": "ghcr.io/example/nixie-codex:0.9.0@sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
        "computer": "ghcr.io/example/nixie-computer:0.9.0@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "conversation": "ghcr.io/example/nixie-conversation:0.9.0@sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "fetch": "ghcr.io/example/nixie-fetch:0.9.0@sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        "loop": "ghcr.io/example/nixie-loop:0.9.0@sha256:9999999999999999999999999999999999999999999999999999999999999999",
        "render": "ghcr.io/example/nixie-render:0.9.0@sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      },
      "tag": "v0.9.0",
      "version": "0.9.0",
    }
  `);
});

test('it builds the same manifest from the same inputs', () => {
  const inputs = {
    version: '0.9.0',
    commit: '4f1c2b7e9a0d3c5b6e8f1a2c4d6e8f0a1b3c5d7e',
    images: {
      server: `ghcr.io/example/nixie@sha256:${'a'.repeat(64)}`,
      web: `ghcr.io/example/nixie-web@sha256:${'b'.repeat(64)}`,
      backup: `ghcr.io/example/nixie-backup@sha256:${'e'.repeat(64)}`,
    },
    sandboxImages: {
      conversation: `ghcr.io/example/nixie-conversation@sha256:${'c'.repeat(64)}`,
      fetch: `ghcr.io/example/nixie-fetch@sha256:${'d'.repeat(64)}`,
      code: `ghcr.io/example/nixie-code@sha256:${'f'.repeat(64)}`,
      codex: `ghcr.io/example/nixie-codex@sha256:${'e'.repeat(64)}`,
      computer: `ghcr.io/example/nixie-computer@sha256:${'a'.repeat(64)}`,
      render: `ghcr.io/example/nixie-render@sha256:${'b'.repeat(64)}`,
      loop: `ghcr.io/example/nixie-loop@sha256:${'9'.repeat(64)}`,
    },
    migrations: { since: null, added: [], readableByReleaseBefore: null },
    configSchema: { since: null, breaking: [] },
  };

  expect(buildReleaseManifest(inputs)).toStrictEqual(buildReleaseManifest(inputs));
});

test('it keeps the port of a registry host', () => {
  const manifest = buildReleaseManifest({
    version: '0.9.0',
    commit: '4f1c2b7e9a0d3c5b6e8f1a2c4d6e8f0a1b3c5d7e',
    images: {
      server: `registry.test:5000/nixie@sha256:${'a'.repeat(64)}`,
      web: `registry.test:5000/nixie-web@sha256:${'b'.repeat(64)}`,
      backup: `registry.test:5000/nixie-backup@sha256:${'e'.repeat(64)}`,
    },
    sandboxImages: {
      conversation: `registry.test:5000/nixie-conversation@sha256:${'c'.repeat(64)}`,
      fetch: `registry.test:5000/nixie-fetch@sha256:${'d'.repeat(64)}`,
      code: `registry.test:5000/nixie-code@sha256:${'f'.repeat(64)}`,
      codex: `registry.test:5000/nixie-codex@sha256:${'e'.repeat(64)}`,
      computer: `registry.test:5000/nixie-computer@sha256:${'a'.repeat(64)}`,
      render: `registry.test:5000/nixie-render@sha256:${'b'.repeat(64)}`,
      loop: `registry.test:5000/nixie-loop@sha256:${'9'.repeat(64)}`,
    },
    migrations: { since: null, added: [], readableByReleaseBefore: null },
    configSchema: { since: null, breaking: [] },
  });

  expect(manifest.images.server).toBe(`registry.test:5000/nixie:0.9.0@sha256:${'a'.repeat(64)}`);
});

test('it refuses an image that is not named by its digest', () => {
  expect(() =>
    buildReleaseManifest({
      version: '0.9.0',
      commit: '4f1c2b7e9a0d3c5b6e8f1a2c4d6e8f0a1b3c5d7e',
      images: {
        server: 'ghcr.io/example/nixie:0.9.0',
        web: `ghcr.io/example/nixie-web@sha256:${'b'.repeat(64)}`,
        backup: `ghcr.io/example/nixie-backup@sha256:${'e'.repeat(64)}`,
      },
      sandboxImages: {
        conversation: `ghcr.io/example/nixie-conversation@sha256:${'c'.repeat(64)}`,
        fetch: `ghcr.io/example/nixie-fetch@sha256:${'d'.repeat(64)}`,
        code: `ghcr.io/example/nixie-code@sha256:${'f'.repeat(64)}`,
        codex: `ghcr.io/example/nixie-codex@sha256:${'e'.repeat(64)}`,
        computer: `ghcr.io/example/nixie-computer@sha256:${'a'.repeat(64)}`,
        render: `ghcr.io/example/nixie-render@sha256:${'b'.repeat(64)}`,
        loop: `ghcr.io/example/nixie-loop@sha256:${'9'.repeat(64)}`,
      },
      migrations: { since: null, added: [], readableByReleaseBefore: null },
      configSchema: { since: null, breaking: [] },
    }),
  ).toThrowWithMessage(Error, /"ghcr\.io\/example\/nixie:0\.9\.0" is not an image named/u);
});
