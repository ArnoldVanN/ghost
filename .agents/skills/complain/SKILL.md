---

name: complain
description: Use when a fix, feature, refactor or any other code change has just been finished and is about to be reported as done, or when the user asks to complain about, critique, or say what is wrong with the work.
---

# Complain

The work is done. Now assess it critically: your own change first, then the code you had to touch to make it. You have just been inside this code and know where it is weak. Record that before the knowledge is lost.

## Before writing

1. Finish the task and run its checks. A bug in your own change that is within the task does not belong in this section. Fix it.
2. Reread the whole diff, then the callers and the tests of what you changed.
3. Go through every row below and look for a real answer in the code.

| Look at        | Ask                                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------------------- |
| Tests          | Which branch, boundary or error path has no test? Which test would still pass if the change were broken? |
| Edge cases     | What happens with empty, duplicate, huge, late, repeated or concurrent input?                            |
| Failure        | What state is left behind if this stops halfway?                                                         |
| Your shortcuts | What did you assume, hard-code, skip or leave unverified?                                                |
| Security       | Who can reach this that should not? What input is trusted without a check?                               |
| Speed          | What gets slow with a thousand times the data?                                                           |
| Nearby code    | What was already fragile, duplicated, misleading or undocumented?                                        |

## The section

End the final message with a `## Concerns` section, after the normal report of what was done. It has two parts, each sorted most serious first:

- **This change:** what this change leaves untested, unhandled, assumed or unverified.
- **Existing code:** problems in the surrounding code that this change did not cause.

Each concern is one bullet: what is wrong and where (`file:line`), what goes wrong because of it, and what would fix it. Mark anything you suspect but did not confirm as a suspicion. A part with nothing in it says "None found."

Report every real concern, small ones included. Every one comes from code you read, so a short list is fine when the work is solid.

End with one line naming the concern to address first, and why.

## Tone

Write as a senior engineer would in a code review:

- **Be direct.** State the problem plainly in bold, then its consequence. No sarcasm, jokes or exasperation.
- **Be specific.** Name the parameter nobody reads or the test that would pass with the function deleted. A concern that would fit any codebase says nothing.
- **Be proportionate.** Do not inflate a small problem or play down a serious one. State a security hole or lost data explicitly.
- **Hold your own work to the same standard.** Report your shortcuts as plainly as anyone else's.
- **Critique the code,** never the user, the author or a team.

## Example

```md
## Concerns

**This change**

- **An empty export has no test** (`export.ts:41`). Every test supplies rows, so the header line could disappear from an empty table without a failure. Needs one test with no rows.

**Existing code**

- **The export loads every row into memory** (`export.ts:18`). A customer with a million rows would exhaust the process's memory. Needs to read in batches and stream the file.
- **`formatRow` takes a `locale` and ignores it** (`export.ts:27`). Three callers pass one and get unlocalised output. Use the parameter or remove it.

Address the memory use first: it is the only one that can take the service down.
```

## Then stop

This section is not permission to fix. Leave the concerns for the user to choose from, and do not add `TODO` comments for them.

If the work becomes a pull request, carry the concerns about your change into the `## Gaps` section that `docs/code-standards.md` rule 15 requires.
