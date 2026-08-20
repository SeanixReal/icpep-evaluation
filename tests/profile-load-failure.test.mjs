import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const accessSource = new URL("../app/components/access.tsx", import.meta.url);

test("profile read failures do not masquerade as a missing name", async () => {
  const source = await readFile(accessSource, "utf8");
  const view = source.match(
    /export function NameYourselfView\([\s\S]*?\n\}\n\n\/\*\*\n \* Entering a code/,
  )?.[0] ?? "";

  assert.ok(view, "NameYourselfView should still exist");
  assert.match(view, /const \[saveAttempted, setSaveAttempted\] = useState\(false\);/);

  const loadFailure = view.match(/if \(error && !saveAttempted\) \{[\s\S]*?\n  \}/)?.[0] ?? "";
  assert.ok(loadFailure, "an error before a name-save attempt should have its own state");
  assert.match(loadFailure, /Couldn&apos;t load your account/);
  assert.match(loadFailure, /Check your internet connection, then reload this page/);
  assert.match(loadFailure, /window\.location\.reload\(\)/);
  assert.doesNotMatch(loadFailure, /Your full name|onSave\(fullName\)/,
    "a failed profile read must not offer a profile write");

  const submit = view.match(/onSubmit=\{\(event\) => \{[\s\S]*?onSave\(fullName\);[\s\S]*?\}\}/)?.[0] ?? "";
  assert.ok(submit, "the real name form should still submit normally");
  assert.match(submit, /setSaveAttempted\(true\);\s*onSave\(fullName\);/,
    "save failures should keep the editable name form instead of becoming a reload screen");
});
