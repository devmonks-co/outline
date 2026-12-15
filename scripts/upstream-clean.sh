#!/usr/bin/env bash
# FORK-ONLY. Run on a branch meant for a pull request to outline/outline, before opening it.
# Fails when the branch carries fork-only files (flow, OpenSpec, Claude config) or adds a new
# markdown file (upstream's AGENTS.md forbids those).
set -euo pipefail
git fetch -q upstream main
base="$(git merge-base HEAD upstream/main)"
if [ "$base" != "$(git rev-parse upstream/main)" ] && ! git merge-base --is-ancestor "$base" upstream/main; then
  echo "Branch is not based on upstream/main"; exit 1
fi
bad="$(git diff --name-only --diff-filter=ACMR "$base" HEAD | grep -E \
  '^(flow\.conf|CLAUDE\.md|openspec/|\.claude/(agents|rules|commands)/|\.claude/skills/openspec-|scripts/(ci-report|upstream-clean)\.sh|\.github/ISSUE_TEMPLATE/small-change\.md)' || true)"
newmd="$(git diff --name-only --diff-filter=A "$base" HEAD | grep -E '\.md$' || true)"
if [ -n "$bad$newmd" ]; then
  echo "Not clean for upstream:"; printf '%s\n' $bad $newmd; exit 1
fi
echo "Clean: $(git diff --name-only "$base" HEAD | wc -l | tr -d ' ') files, none fork-only"
