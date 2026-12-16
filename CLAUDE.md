# devmonks-co/outline (fork)

Devmonks' fork of [Outline](https://github.com/outline/outline). We use it to fix gaps we hit
(first: the Notion importer) and send the fixes upstream. Our self-hosted instance builds from
this fork.

@AGENTS.md

`AGENTS.md` is upstream's coding guide and applies to every change here.

## Branches

| Branch | What it is |
|---|---|
| `main` | Exact mirror of `outline/outline` main. Never commit to it |
| `dev` | Default branch: `main` plus the flow workflow files below. Our pull requests go here |
| `upstream/<topic>` | Cut from `upstream/main` for a pull request to outline/outline. Code only |

**Fork-only files** (never in an upstream pull request): `CLAUDE.md`, `flow.conf`,
`scripts/ci-report.sh`, `scripts/upstream-clean.sh`, `openspec/`, `.claude/agents`,
`.claude/rules`, `.claude/commands`, `.claude/settings.json`, `.claude/skills/openspec-*`,
`.github/ISSUE_TEMPLATE/small-change.md`.

## Sending a fix upstream

1. Merge it into `dev` through the flow (below).
2. `git checkout -b upstream/<topic> upstream/main`, then bring over only the code files:
   `git checkout dev -- <paths>` (never cherry-pick the squash commit whole: it holds the
   OpenSpec archive).
3. `bash scripts/upstream-clean.sh` must print "Clean".
4. Open the pull request to outline/outline by hand. The author signs Outline's CLA
   (cla-assistant); unsigned pull requests are closed after 14 days.

## This repo is public

Everything here is public: code, OpenSpec text, commits, pull request text. Describe bugs
generically. Never name a customer's Notion pages, databases, people or counts.

## Local setup

```
yarn install --immutable          # Node 26 (or 24/22, see package.json engines), yarn via corepack
bash scripts/ci-report.sh light   # lint, types, app/shared tests in the changed folders
bash scripts/ci-report.sh full    # light + throwaway Postgres/Redis on 55432/56379, migrate,
                                  # server and plugin tests in the changed folders
# Docs, OpenSpec and .claude changes run nothing; a test-setup change runs that whole side.
```

## How work moves

Every change takes one of three lanes: small without behaviour change (issue), small behaviour
change (OpenSpec `light`), or feature (OpenSpec `spec-driven` on an integration branch).
Pull requests go into `dev`. Details: `.claude/rules/flow.md`.

## Checks

The check runs in Claude's cloud on every pull request from a `devmonks-co` member and posts
`Claude CI (<mode>): PASS <sha>` on it. That comment is the merge gate. Pull requests from
anyone else are not checked. Upstream's own CI runs on the real pull request to outline/outline.
