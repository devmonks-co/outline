#!/usr/bin/env bash
# Runs the light or the full check one step at a time and prints one result line per step,
# so whoever runs it (a person, a cloud session) can relay the result without judging it.
# The exit code is the verdict. Everything project-specific lives in flow.conf.
#
#   bash scripts/ci-report.sh light   the light steps
#   bash scripts/ci-report.sh full    the full steps
#   bash scripts/ci-report.sh pr      for a cloud session started by a pull request: picks
#                                     light or full (pick_mode), returns at once and prints a
#                                     folder; the check runs detached, posts its result on the
#                                     pull request, then writes the folder's `done` file.
set -u

SELF="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT" || exit 2
BASE_BRANCH=dev
CRITICAL_PATHS=''
LIGHT_STEPS=()
FULL_STEPS=()
# shellcheck source=/dev/null
source "$ROOT/flow.conf" || {
  echo "flow.conf is missing at the repository root" >&2
  exit 2
}
: "${REPO:?set REPO=owner/name in flow.conf}"
if [ "${#LIGHT_STEPS[@]}" -eq 0 ] || [ "${#FULL_STEPS[@]}" -eq 0 ]; then
  echo "flow.conf must set LIGHT_STEPS and FULL_STEPS" >&2
  exit 2
fi
# Optional hooks from flow.conf:
#   flow_env     runs before every mode (PATH, default env values)
#   flow_setup   runs before the steps of every run (start Docker, install an SDK). Its first
#                argument is the mode, light or full. FLOW_PR=1 is set in a pull request run,
#                for set-up that belongs only in the cloud VM.
# Optional value from flow.conf:
#   VERSIONS_CMD a command whose output goes on the report's first line (for example `node -v`)
if declare -F flow_env >/dev/null; then flow_env; fi

run_steps() {
  local mode="$1" steps log_dir failed=() entry name command log started count open
  if [ "$mode" = full ]; then
    steps=("${FULL_STEPS[@]}")
  else
    steps=("${LIGHT_STEPS[@]}")
  fi
  log_dir="$(mktemp -d)"
  count="${#steps[@]}"

  # Set-up runs first, so the version on the first line is the one the steps will use.
  local setup_ok=1
  if declare -F flow_setup >/dev/null && ! flow_setup "$mode" >"$log_dir/setup.log" 2>&1; then
    setup_ok=0
  fi
  echo "CI-REPORT mode=$mode commit=$(git rev-parse --short HEAD)${VERSIONS_CMD:+ $(bash -c "$VERSIONS_CMD" 2>/dev/null | head -n 1)}"
  if [ "$setup_ok" -eq 0 ]; then
    echo "FAIL setup"
    echo "--- setup: last 40 lines ---"
    tail -n 40 "$log_dir/setup.log"
    echo "--- end setup ---"
    echo "RESULT: FAIL (setup)"
    return 1
  fi
  # An OpenSpec change is archived in the pull request that brings it into the base branch, so
  # the base branch never holds an open change (.claude/rules/flow.md). Checked only in a pull
  # request run into the base branch: a piece on an integration branch still has its change open.
  if [ "${FLOW_PR:-}" = 1 ] && [ "$FLOW_BASE" = "$BASE_BRANCH" ] && [ -d openspec/changes ]; then
    count=$((count + 1))
    open="$(find openspec/changes -mindepth 1 -maxdepth 1 -type d ! -name archive -exec basename {} \; | sort | tr '\n' ' ')"
    if [ -z "$open" ]; then
      echo "PASS specs:archived 0s"
    else
      echo "FAIL specs:archived 0s"
      failed+=("specs:archived")
      echo "--- specs:archived ---"
      echo "Open OpenSpec changes: $open"
      echo "Archive each one (openspec archive <name> -y) as the last commit of this pull request."
      echo "--- end specs:archived ---"
    fi
  fi
  for entry in "${steps[@]}"; do
    name="${entry%%|*}"
    command="${entry#*|}"
    log="$log_dir/${name//[^A-Za-z0-9_-]/-}.log"
    started=$SECONDS
    if bash -c "$command" >"$log" 2>&1; then
      echo "PASS $name $((SECONDS - started))s"
    else
      echo "FAIL $name $((SECONDS - started))s"
      failed+=("$name")
      echo "--- $name: last 40 lines ---"
      tail -n 40 "$log"
      echo "--- end $name ---"
    fi
  done

  if [ "${#failed[@]}" -eq 0 ]; then
    echo "RESULT: PASS ($count steps)"
    return 0
  fi
  echo "RESULT: FAIL (${#failed[@]} of $count steps: ${failed[*]})"
  return 1
}

# Which check a pull request gets (see .claude/rules/flow.md):
#   into any branch but the base branch   light: a piece of a bigger change, checked in full
#                                         when its integration branch goes to the base branch
#   into the base branch, critical path   full, whatever its labels say
#   into the base branch, check:light     light: a straightforward change
#   into the base branch, anything else   full
pick_mode() {
  local base="$1" critical="$2" labels="$3"
  if [ "$base" != "$BASE_BRANCH" ]; then
    echo light
  elif [ -n "$critical" ]; then
    echo full
  elif grep -qx 'check:light' <<<"$labels"; then
    echo light
  else
    echo full
  fi
}

# Finds the open pull request of the checked-out commit and starts the worker.
# Only REST calls through `gh api`: the cloud proxy blocks `gh pr` and `gh issue`.
start_for_pull_request() {
  local sha found pr base mode dir critical='' labels files expected
  sha="$(git rev-parse HEAD)"
  found="$(gh api "repos/$REPO/commits/$sha/pulls" \
    --jq '[.[] | select(.state == "open")][0] | "\(.number) \(.base.ref)"' 2>/dev/null)"
  pr="${found%% *}"
  base="${found#* }"
  if ! [[ "$pr" =~ ^[0-9]+$ ]]; then
    echo "no open pull request for $sha" >&2
    return 3
  fi
  # Unknown counts as critical: when the file list cannot be read, or is not complete, the
  # pull request gets the full check. A label must never lower the check by accident.
  if [ -n "$CRITICAL_PATHS" ]; then
    expected="$(gh api "repos/$REPO/pulls/$pr" --jq '.changed_files' 2>/dev/null)"
    # One line per file: the name, then a tab and the old name when the file was moved, so a
    # file moved out of a critical folder still counts.
    if files="$(gh api --paginate "repos/$REPO/pulls/$pr/files?per_page=100" \
      --jq '.[] | [.filename, (.previous_filename // empty)] | @tsv' 2>/dev/null)" &&
      [ -n "$files" ] && [ "$(grep -c . <<<"$files")" = "$expected" ]; then
      critical="$(tr '\t' '\n' <<<"$files" | grep -E "$CRITICAL_PATHS" | head -n 5 | tr '\n' ' ')"
    else
      critical="(the list of changed files could not be read in full)"
    fi
  fi
  labels="$(gh api "repos/$REPO/issues/$pr/labels" --jq '.[].name' 2>/dev/null)"
  # A label is added a moment after the pull request opens, and the check starts on "opened",
  # so the label can be missed. A line `check:light` in the pull request text counts the same:
  # the text is set in the call that opens it. Only for an author who could add the label
  # anyway: the text of an outside pull request must not choose its own check.
  case "$(gh api "repos/$REPO/pulls/$pr" --jq '.author_association' 2>/dev/null)" in
    OWNER | MEMBER | COLLABORATOR)
      if gh api "repos/$REPO/pulls/$pr" --jq '.body // ""' 2>/dev/null | tr -d '\r' | grep -qx 'check:light'; then
        labels="$(printf '%s\ncheck:light' "$labels")"
      fi
      ;;
  esac
  dir="$(mktemp -d)"
  mode="$(pick_mode "$base" "$critical" "$labels")"
  if [ -n "$critical" ] && [ "$mode" = full ]; then
    echo "CRITICAL PATH: full check forced. The reviewer says whether the owner must approve (only an uncertain or complex change). Touches: $critical" >"$dir/notice.txt"
  elif [ -n "$critical" ]; then
    echo "CRITICAL PATH: this piece got the light check; the full check runs when its integration branch goes to $BASE_BRANCH. The reviewer says whether the owner must approve (only an uncertain or complex change). Touches: $critical" >"$dir/notice.txt"
  fi
  FLOW_BASE="$base" nohup bash "$SELF" pr-worker "$mode" "$pr" "$dir" >"$dir/worker.log" 2>&1 &
  echo "$dir"
}

# Runs the check, posts the report as a pull request comment, writes `done`.
# The first comment line is the gate: "Claude CI (<mode>): PASS|FAIL <commit>".
run_for_pull_request() {
  local mode="$1" pr="$2" dir="$3" code verdict posted
  FLOW_PR=1 bash "$SELF" "$mode" >"$dir/report.txt" 2>&1
  code=$?
  if [ "$code" -eq 0 ]; then verdict=PASS; else verdict=FAIL; fi
  {
    echo "Claude CI ($mode): $verdict $(git rev-parse --short HEAD)"
    echo
    if [ -f "$dir/notice.txt" ]; then
      cat "$dir/notice.txt"
      echo
    fi
    echo '```'
    cat "$dir/report.txt"
    echo '```'
  } >"$dir/comment.md"
  if gh api -X POST "repos/$REPO/issues/$pr/comments" -F "body=@$dir/comment.md" \
    >/dev/null 2>"$dir/post-error.txt"; then
    posted="posted on #$pr"
  else
    posted="NOT posted on #$pr: $(head -c 300 "$dir/post-error.txt")"
  fi
  echo "exit=$code $posted" >"$dir/done"
}

# The steps can read the base branch: FLOW_BASE (for a "tests of changed files" step).
export FLOW_BASE="${FLOW_BASE:-$BASE_BRANCH}"

case "${1:-light}" in
  light | full)
    run_steps "$1"
    ;;
  pr)
    start_for_pull_request
    ;;
  pr-worker)
    run_for_pull_request "$2" "$3" "$4"
    ;;
  pick-mode)
    # For testing: ci-report.sh pick-mode <base> <critical files> <labels, one per line>
    pick_mode "${2:-}" "${3:-}" "${4:-}"
    ;;
  *)
    echo "usage: ci-report.sh light|full|pr   (pick-mode <base> <critical> <labels> is for tests)" >&2
    exit 2
    ;;
esac
