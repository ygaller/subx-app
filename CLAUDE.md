# Rules for this repository

## Merging

Always merge locally, never through GitHub: no merge button, no `gh pr merge`, no auto-merge. GitHub puts the
account's own email address on the merge commits it creates, and this repository is public.

1. Check that `git config user.email` ends in `@users.noreply.github.com`.
2. Merge into `main` on this computer.
3. Run `scripts/check-public.sh`. Push `main` only if it passes.
