#!/bin/sh
# Updates, builds and opens the Mac app from this source checkout. ~/Desktop/Stagerow.command runs
# it (see docs/user/install.md). The app asks for an update by leaving a file and quitting.
#
# A pull can replace this file while it runs. Keep everything in functions, and start the new
# version with `exec` after a pull, so one run never mixes two versions.

say() {
  printf '%s\n' "$*"
}

pause() {
  if [ -t 0 ]; then
    printf '%s ' "$1"
    read -r _
  fi
}

saved() {
  cat "$1" 2>/dev/null
}

# "updating" or "running" when another launcher has this checkout, else nothing.
other_launcher() {
  read -r pid phase 2>/dev/null <"$lock" || return 0
  [ "$pid" = "$$" ] && return 0
  if ps -p "$pid" -o command= 2>/dev/null | grep -q stagerow-launcher; then
    say "$phase"
  fi
}

# Fast-forwards to the branch this checkout tracks. Without network the app still opens.
pull() {
  say "Checking for updates..."
  if ! git fetch --quiet; then
    problem="Couldn't reach the update server."
  elif [ -z "$requested" ] &&
    [ "$(git rev-parse --verify --quiet '@{upstream}')" = "$(saved "$failed")" ]; then
    say "Skipping the update that failed last time. Press Update in Stagerow to try it again."
  elif ! git merge --quiet --ff-only '@{upstream}'; then
    problem="Couldn't update."
  fi
  if [ -n "$problem" ]; then
    say "$problem Opening the version you already have."
    # Someone who pressed Update should see why nothing changed.
    [ -z "$requested" ] || pause "Press Return to continue."
  fi
}

# Copies the working build aside. One left by an interrupted update is already the good one.
back_up() {
  built=$(saved "$built_file")
  [ -n "$built" ] || return 0
  [ "$(saved "$backup/commit")" != "$built" ] || return 0
  rm -rf "$backup" "$backup.tmp"
  mkdir "$backup.tmp" || return 0
  for output in $outputs; do
    mkdir -p "$backup.tmp/$output" && cp -R "$output/." "$backup.tmp/$output" || {
      rm -rf "$backup.tmp"
      return 0
    }
  done
  say "$built" >"$backup.tmp/commit"
  mv "$backup.tmp" "$backup"
}

# Puts back the working build and its source. Refuses to move past commits that exist only here.
restore() {
  previous=$(saved "$backup/commit")
  [ -n "$previous" ] || return 1
  git merge-base --is-ancestor "$previous" HEAD || return 1
  git merge-base --is-ancestor HEAD '@{upstream}' || return 1
  for output in $outputs; do
    rm -rf "$output" && mkdir -p "$output" && cp -R "$backup/$output/." "$output" || return 1
  done
  # Last, so an interruption before this still counts as "needs a build". Keeps local edits.
  git reset --quiet --keep "$previous" || return 1
  vp i || say "Couldn't put the old packages back. Stagerow may not open until the next update."
  rm -rf "$backup"
}

build() {
  version=$(git rev-parse HEAD)
  [ "$version" != "$(saved "$built_file")" ] || return 0
  say "Building Stagerow. This takes a few minutes..."
  back_up
  if vp i && vp run --filter @t3tools/desktop ensure:electron && vp run build:desktop; then
    say "$version" >"$built_file"
    rm -rf "$backup" "$failed"
    return 0
  fi
  say "$version" >"$failed"
  say ""
  say "The update failed. Copy the error above to your agent."
  pause "Press Return to go back to the version you had."
  if ! restore; then
    say "There is no earlier version to go back to. Double-click Stagerow to try again."
    rm -f "$lock"
    exit 1
  fi
}

main() {
  PATH="$HOME/.vite-plus/bin:$PATH"
  export PATH
  repo=$(cd "$(dirname "$0")/.." && pwd -P) && cd "$repo" || exit 1
  state=$(git rev-parse --absolute-git-dir) || exit 1
  built_file=$state/stagerow-built
  failed=$state/stagerow-failed
  backup=$state/stagerow-previous
  lock=$state/stagerow-launcher
  request=$state/stagerow-update-request
  outputs="apps/server/dist apps/desktop/dist-electron"
  self=$repo/scripts/stagerow-launcher.sh
  problem=
  step=${1:-pull}
  requested=${2:-}

  case $(other_launcher) in
    running)
      # The running app comes to the front. Building now would replace files it is using.
      exec vp run start:desktop
      ;;
    ?*)
      say "Stagerow is already updating in another Terminal window."
      exit 0
      ;;
  esac

  if [ "$step" = pull ]; then
    say "$$ updating" >"$lock"
    pull
    exec /bin/sh "$self" build
  fi

  build
  rm -f "$request"
  say "$$ running" >"$lock"
  STAGEROW_UPDATE_REQUEST_FILE=$request vp run start:desktop
  status=$?
  if [ -e "$request" ]; then
    exec /bin/sh "$self" pull requested
  fi
  rm -f "$lock"
  exit "$status"
}

main "$@"
exit
