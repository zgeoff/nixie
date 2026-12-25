import { expectTypeOf, test } from 'bun:test';
import type { ForgetDescription, WebModule } from './types.ts';

test('it takes only the operations of its own feature as those that erase or run a program', () => {
  interface NamesCode {
    readonly name: 'files';
    readonly erasingOperations: readonly ['code.forget'];
  }

  interface RunsCode {
    readonly name: 'files';
    readonly programOperations: readonly ['code.run'];
  }

  expectTypeOf<NamesCode>().not.toExtend<WebModule<'files'>>();
  expectTypeOf<RunsCode>().not.toExtend<WebModule<'files'>>();

  expectTypeOf<{
    readonly name: 'code';
    readonly erasingOperations: readonly ['code.forget'];
    readonly programOperations: readonly ['code.run'];
  }>().toExtend<WebModule<'code'>>();
});

test("it watches its own feature's names and core's, and no other feature's", () => {
  interface Watching<Prefix extends string> {
    readonly name: 'tasks';
    readonly watches: readonly [
      { readonly eventKindPrefix: Prefix; readonly operations: readonly ['tasks.list'] },
    ];
  }

  expectTypeOf<Watching<'tasks.'>>().toExtend<WebModule<'tasks'>>();
  expectTypeOf<Watching<'kernel.held'>>().toExtend<WebModule<'tasks'>>();
  expectTypeOf<Watching<'time.'>>().not.toExtend<WebModule<'tasks'>>();
});

test("it describes a forget with its own feature's action alone", () => {
  interface ForgetsRun {
    readonly lines: readonly [];
    readonly forget: {
      readonly operation: 'code.forget';
      readonly input: { readonly run: string };
    };
  }

  expectTypeOf<ForgetsRun>().toExtend<ForgetDescription<'code'>>();
  expectTypeOf<ForgetsRun>().not.toExtend<ForgetDescription<'files'>>();
});
