import { expect, test } from 'bun:test';
import { isSDKVersionChanged } from './is-sdk-version-changed.ts';

test.each([
  {
    name: 'a catalog version bump in package.json',
    diff: 'diff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -31 +31 @@\n-      "@anthropic-ai/claude-agent-sdk": "0.3.330",\n+      "@anthropic-ai/claude-agent-sdk": "0.3.331",',
    expected: true,
  },
  {
    name: 'a catalog version bump in bun.lock',
    diff: 'diff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1689 +1689 @@\n-    "@anthropic-ai/claude-agent-sdk": "0.3.330",\n+    "@anthropic-ai/claude-agent-sdk": "0.3.331",',
    expected: true,
  },
  {
    name: 'a workspace dependency bump in bun.lock',
    diff: 'diff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1430 +1430 @@\n-        "@anthropic-ai/claude-agent-sdk": "0.3.330",\n+        "@anthropic-ai/claude-agent-sdk": "0.3.331",',
    expected: true,
  },
  {
    name: 'a locked package entry bump in bun.lock',
    diff: 'diff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1774 +1774 @@\n-    "@anthropic-ai/claude-agent-sdk": ["@anthropic-ai/claude-agent-sdk@0.3.330", "", { "optionalDependencies": { "@anthropic-ai/claude-agent-sdk-linux-x64": "0.3.330" } }, "sha512-oldhash=="],\n+    "@anthropic-ai/claude-agent-sdk": ["@anthropic-ai/claude-agent-sdk@0.3.331", "", { "optionalDependencies": { "@anthropic-ai/claude-agent-sdk-linux-x64": "0.3.331" } }, "sha512-newhash=="],',
    expected: true,
  },
  {
    name: "a platform package's entry alone in bun.lock, a needless run that costs less than a missed one",
    diff: 'diff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1784 +1784 @@\n-    "@anthropic-ai/claude-agent-sdk-linux-x64": ["@anthropic-ai/claude-agent-sdk-linux-x64@0.3.330", "", { "os": "linux", "cpu": "x64" }, "sha512-oldhash=="],\n+    "@anthropic-ai/claude-agent-sdk-linux-x64": ["@anthropic-ai/claude-agent-sdk-linux-x64@0.3.330", "", { "os": "linux", "cpu": "x64" }, "sha512-newhash=="],',
    expected: true,
  },
  {
    name: 'a removed SDK dependency',
    diff: 'diff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -31 +30,0 @@\n-      "@anthropic-ai/claude-agent-sdk": "0.3.330",',
    expected: true,
  },
  {
    name: 'a version on a line apart from the SDK name, which the formatter joins and bun never writes',
    diff: 'diff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -32 +32 @@\n-        "0.3.330",\n+        "0.3.331",',
    expected: false,
  },
  {
    name: 'another package bumped in the same file',
    diff: 'diff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -32 +32 @@\n-      "@atcx/client": "9.2.1",\n+      "@atcx/client": "9.2.2",',
    expected: false,
  },
  {
    name: 'an SDK line in a file that holds no version',
    diff: 'diff --git a/docs/notes.md b/docs/notes.md\n--- a/docs/notes.md\n+++ b/docs/notes.md\n@@ -1 +1 @@\n+Run @anthropic-ai/claude-agent-sdk probes.',
    expected: false,
  },
  {
    name: 'an SDK line in a package.json that is not the root one',
    diff: 'diff --git a/guests/conversation/package.json b/guests/conversation/package.json\n--- a/guests/conversation/package.json\n+++ b/guests/conversation/package.json\n@@ -1 +1 @@\n+    "@anthropic-ai/claude-agent-sdk": "catalog:",',
    expected: false,
  },
  {
    name: 'an SDK name in unchanged context only',
    diff: 'diff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1,1 +1,1 @@\n "@anthropic-ai/claude-agent-sdk": "0.3.330",\n-    "other@1.0.0": ["other@1.0.0"],\n+    "other@1.0.1": ["other@1.0.1"],',
    expected: false,
  },
  {
    name: 'an SDK bump in bun.lock after an unrelated file',
    diff: 'diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n+text\ndiff --git a/bun.lock b/bun.lock\n--- a/bun.lock\n+++ b/bun.lock\n@@ -1689 +1689 @@\n+    "@anthropic-ai/claude-agent-sdk": "0.3.331",',
    expected: true,
  },
  { name: 'an empty diff', diff: '', expected: false },
])('#isSDKVersionChanged returns $expected for $name', (row) => {
  expect(isSDKVersionChanged(row.diff)).toStrictEqual(row.expected);
});
