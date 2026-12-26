#!/usr/bin/env bun
import { buildNixieForImport } from './build-nixie-for-import.ts';
import { runV1Import } from './run-v1-import.ts';
import { V1_IMPORTERS } from './v1-importers.ts';

process.exitCode = await runV1Import({
  build: buildNixieForImport,
  importers: V1_IMPORTERS,
  args: process.argv.slice(2),
  env: process.env,
});
