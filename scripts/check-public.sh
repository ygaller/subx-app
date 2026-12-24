#!/usr/bin/env bash
# Fails if tracked files or commit authors contain data that must not be public.
set -uo pipefail
fail=0
report() { echo "$1"; echo "$2"; fail=1; }

# The gserviceaccount address is part of the public URL of Google's signing keys, not a person.
# Files and line numbers only, so a real secret is never echoed into CI logs.
emails=$(git grep -nIoE '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}' -- ':!package-lock.json' \
  | grep -vE '@(example\.(com|org)|users\.noreply\.github\.com)$' \
  | grep -vE ':securetoken@system\.gserviceaccount\.com$' | cut -d: -f1,2 | sort -u)
[ -n "$emails" ] && report "Email address in:" "$emails"

keys=$(git grep -nIE 'AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\.eyJ' | cut -d: -f1,2)
[ -n "$keys" ] && report "Possible key or token in:" "$keys"

hosts=$(git grep -nIE '[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev' | cut -d: -f1,2)
[ -n "$hosts" ] && report "Deployed app address in:" "$hosts"

samples=$(git ls-files | grep -E '^samples/|(^|/)\.dev\.vars$|(^|/)\.env$')
[ -n "$samples" ] && report "Private file is tracked:" "$samples"

authors=$(git log --format='%h %ae%n%h %ce' | grep -vE '(@users\.noreply\.github\.com|noreply@github\.com)$' | cut -d' ' -f1 | sort -u)
[ -n "$authors" ] && report "Commit uses a personal email:" "$authors"

[ $fail -eq 0 ] && echo "No personal data or secrets found."
exit $fail
