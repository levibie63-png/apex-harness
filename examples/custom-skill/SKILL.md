---
name: changelog-writer
description: Draft Keep-a-Changelog release notes from git diff or merged commits
---
# Changelog Writer

Follow these steps when drafting changelog entries:

1. Inspect the actual diff or commit history (`git log` / `git diff`) rather than guessing what changed.
2. Group verified changes under standard Keep a Changelog headings: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`.
3. Write concise, user-facing bullet points that describe observable behavior rather than internal variable renames.
4. Omit empty sections and avoid speculative claims about untested platforms or unverified benchmarks.
