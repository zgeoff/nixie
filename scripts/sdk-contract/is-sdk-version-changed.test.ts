import { expect, test } from 'bun:test';
import { isSDKVersionChanged } from './is-sdk-version-changed.ts';

test.each([
  {
    name: 'a catalog version bump in package.json',
    diff: 'diff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -1,1 +1,1 @@\n-      "@anthropic-ai/claude-agent-sdk": "0.3.330",\n+      "@anthropic-ai/claude-agent-sdk": "0.3.331",',
    expected: true,
  },
  {
    name: 'a locked version bump in bun.lock',
    diff: 'diff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1,1 +1,1 @@\n-    "@anthropic-ai/claude-agent-sdk@0.3.330": ["@anthropic-ai/claude-agent-sdk@0.3.330", "", {}],\n+    "@anthropic-ai/claude-agent-sdk@0.3.331": ["@anthropic-ai/claude-agent-sdk@0.3.331", "", {}],',
    expected: true,
  },
  {
    name: 'a removed SDK dependency',
    diff: 'diff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -1,1 +1,1 @@\n-      "@anthropic-ai/claude-agent-sdk": "0.3.330",',
    expected: true,
  },
  {
    name: 'another package bumped in the same file',
    diff: 'diff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -1,1 +1,1 @@\n-      "@atcx/client": "9.2.1",\n+      "@atcx/client": "9.2.2",',
    expected: false,
  },
  {
    name: 'an SDK line in a file that holds no version',
    diff: 'diff --git a/docs/notes.md b/docs/notes.md\n--- a/docs/notes.md\n+++ b/docs/notes.md\n@@ -1,1 +1,1 @@\n+Run @anthropic-ai/claude-agent-sdk probes.',
    expected: false,
  },
  {
    name: 'an SDK line in a package.json that is not the root one',
    diff: 'diff --git a/guests/conversation/package.json b/guests/conversation/package.json\n--- a/guests/conversation/package.json\n+++ b/guests/conversation/package.json\n@@ -1,1 +1,1 @@\n+    "@anthropic-ai/claude-agent-sdk": "catalog:",',
    expected: false,
  },
  {
    name: 'an SDK name in unchanged context only',
    diff: 'diff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1,1 +1,1 @@\n "@anthropic-ai/claude-agent-sdk": "0.3.330",\n-    "other@1.0.0": ["other@1.0.0"],\n+    "other@1.0.1": ["other@1.0.1"],',
    expected: false,
  },
  {
    name: 'an SDK bump in bun.lock after an unrelated file',
    diff: 'diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1,1 +1,1 @@\n+text\ndiff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1,1 +1,1 @@\n+    "@anthropic-ai/claude-agent-sdk@0.3.331": [],',
    expected: true,
  },
  { name: 'an empty diff', diff: '', expected: false },
])('#isSDKVersionChanged returns $expected for $name', (row) => {
  expect(isSDKVersionChanged(row.diff)).toBe(row.expected);
});
