import { expectTypeOf, test } from 'bun:test';
import type { ForgetCall, WebModule } from './types.ts';

test('it lets a module name a script that only its own feature runs', () => {
  interface DisplaysScript<Name extends string> {
    readonly name: 'garden';
    readonly javascriptInput: { readonly operation: Name; readonly field: 'code' };
  }

  expectTypeOf<DisplaysScript<'garden.run'>>().toExtend<WebModule<'garden'>>();
  expectTypeOf<DisplaysScript<'paper.run'>>().not.toExtend<WebModule<'garden'>>();
});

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

test('it takes a forget that only the assistant may call as one that erases, and no other such action', () => {
  interface Erasing<Operation extends string> {
    readonly name: 'texts';
    readonly erasingOperations: readonly [Operation];
  }

  expectTypeOf<Erasing<'texts.forget'>>().toExtend<WebModule<'texts'>>();
  expectTypeOf<Erasing<'texts.send'>>().not.toExtend<WebModule<'texts'>>();
});

test("it watches its own feature's names and core's, and no other feature's", () => {
  interface Watching<Prefix extends string> {
    readonly name: 'rules';
    readonly watches: readonly [
      { readonly eventKindPrefix: Prefix; readonly operations: readonly ['rules.list'] },
    ];
  }

  expectTypeOf<Watching<'rules.'>>().toExtend<WebModule<'rules'>>();
  expectTypeOf<Watching<'kernel.held'>>().toExtend<WebModule<'rules'>>();
  expectTypeOf<Watching<'time.'>>().not.toExtend<WebModule<'rules'>>();
});

test("it describes a forget with its own feature's action alone", () => {
  interface ForgetsRun {
    readonly lines: readonly [];
    readonly forget: {
      readonly operation: 'code.forget';
      readonly input: { readonly run: string };
    };
  }

  expectTypeOf<ForgetsRun['forget']>().toExtend<ForgetCall<'code'>>();
  expectTypeOf<ForgetsRun['forget']>().not.toExtend<ForgetCall<'files'>>();
});
