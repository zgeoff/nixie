import { CHILD_VARIABLE, OPENING_VARIABLE } from '../constants.ts';
import { runProgram } from './run-program.ts';
import { runReplayChild } from './run-replay-child.ts';

// One file plays both parts: the program that asks for work, and the child that each replay gets.
await (process.env[CHILD_VARIABLE] === undefined
  ? runProgram(process.env[OPENING_VARIABLE] ?? '')
  : runReplayChild());

process.exit(0);
