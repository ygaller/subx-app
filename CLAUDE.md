# Rules for this repository

## Pull requests

Work on a branch and open a pull request for every change. Don't push changes straight to `main` without one.

## Merging

Always merge locally, never through GitHub: no merge button, no `gh pr merge`, no auto-merge. GitHub puts the
account's own email address on the merge commits it creates, and this repository is public.

1. Check that `git config user.email` ends in `@users.noreply.github.com`.
2. Merge the pull request's branch into `main` on this computer. Don't squash or rebase it, so that GitHub marks the
   pull request as merged after the push.
3. Run `scripts/check-public.sh`. Push `main` only if it passes.
