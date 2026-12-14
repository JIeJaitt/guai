# Feature documents

This directory holds the build spec for a feature that is not necessarily in the running app yet. [../README.md](../README.md) describes what the current build does. [../plan.md](../plan.md) is the phase history. [../log.md](../log.md) is the chronology. A document here is the plan for one feature.

Write the document before changing the code for that feature. When the feature lands, change the status line at the top of both language files. Do not leave the spec saying "not implemented" after the code matches it. Do not describe unshipped behavior in `docs/README.md`.

Every document is a pair. `name.md` is English. `name.zh.md` is Chinese. The two files say the same thing. A change to one is not done until the other matches. Product strings that already appear in the window may be quoted so a reader can find them in the source. The Chinese copy of this guide is [agent.zh.md](agent.zh.md).

## What each document records

A complete document has these parts, in this order:

1. Status, date, and the files it expects to change.
2. Background. What is already built, and why this feature is next.
3. Goals and non-goals.
4. Current code. The functions and types a reader must open. Say what they do today.
5. Comparable research. Name the product, quote the behavior that matters, and link the primary page. Mark anything the primary page does not say.
6. Decisions. The choices that later code must follow.
7. Architecture. Where state lives, how a turn moves, and how the new path meets the existing loop.
8. Behavior. One section per mode, screen, or command. Include the failure path.
9. Development guide. An order of code changes, the tests to add, and the exit check. A later change should be able to follow this without inventing a second design.
10. Risks and unresolved items. Unresolved means a primary source did not say it, or this repository has not chosen it. Do not fill the gap with a guess presented as fact.

## Writing rules

Describe the mechanism that will be built. Name the module, the event, and the user action.

Keep research in the research section. The decisions section is this repository's choice after that research.

If a later document replaces an earlier "next" note in `docs/plan.md` or `docs/README.md`, point those notes at the new file in the same change.

## Documents

| English | Chinese | Status | Subject |
| --- | --- | --- | --- |
| [ask-plan-debug-multitask.md](ask-plan-debug-multitask.md) | [ask-plan-debug-multitask.zh.md](ask-plan-debug-multitask.zh.md) | Design, not implemented | Ask, Plan, Debug, and Multitask as one change |
