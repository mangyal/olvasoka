#!/usr/bin/env bash
# A lists-data ág kezelése a listák workflow-jaiban (docs/lists-json-specifikacio.md 5.1).
# A repó (actions/checkout) gyökeréből fut; a checkout tárolt hitelesítését használja.
#
#   lists-data.sh open <dir> [new]   a lists-data ág kivétele a <dir> mappába (git worktree).
#                                    „new”: ha az ág még nincs, üres (kódot nem tartalmazó) ágként indul;
#                                    enélkül a hiányzó ág hiba.
#   lists-data.sh save <dir> <üzenet>  commit és push a lists-data ágra (force push nélkül).
set -euo pipefail

BRANCH=lists-data
cmd=${1:-}; dir=${2:-}
[ -n "$cmd" ] && [ -n "$dir" ] || { echo "Használat: lists-data.sh open|save <dir> …" >&2; exit 2; }

case "$cmd" in
  open)
    if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null; then
      git fetch --quiet --depth=1 origin "$BRANCH:refs/remotes/origin/$BRANCH"
      git worktree add --quiet -B "$BRANCH" "$dir" "origin/$BRANCH"
      echo "lists-data: $(git -C "$dir" log -1 --format='%h %s')"
    elif [ "${3:-}" = new ]; then
      git worktree add --quiet --orphan -b "$BRANCH" "$dir"
      echo "lists-data: az ág még nincs, üres ágként indul (első import)."
    else
      echo "::error::Nincs lists-data ág. Előbb a „Listák importálása (dev)” workflow-t kell futtatni."
      exit 1
    fi
    ;;
  save)
    msg=${3:?üzenet kell}
    git -C "$dir" add -A
    if git -C "$dir" diff --cached --quiet; then
      echo "lists-data: nincs változás, nincs commit."
      exit 0
    fi
    git -C "$dir" -c user.name="github-actions[bot]" \
      -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit --quiet -m "$msg"
    git -C "$dir" push --quiet origin "HEAD:refs/heads/$BRANCH"
    echo "lists-data: $(git -C "$dir" log -1 --format='%h %s')"
    ;;
  *) echo "Ismeretlen parancs: $cmd" >&2; exit 2 ;;
esac
