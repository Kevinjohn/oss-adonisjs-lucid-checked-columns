#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd -P)"
name="${DB_CONTAINER:-checked-columns-pg16}"
port="${DB_PORT:-55435}"
owner_label=org.kevinjohn.checked-columns.worktree
mode_label=org.kevinjohn.checked-columns.mode
invocation_label=org.kevinjohn.checked-columns.invocation
invocation_id="$$-${RANDOM}-${RANDOM}"
pull_timeout=180
create_timeout=60
command="${1:-}"

fail() { echo "$*" >&2; exit 1; }

case "$command" in
  start|stop) [ "$#" -eq 1 ] || fail 'Usage: pg.sh {start|stop|test [arguments]}' ;;
  test) shift ;;
  *) fail 'Usage: pg.sh {start|stop|test [arguments]}' ;;
esac
if ! [[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  fail 'DB_PORT must be an integer from 1 to 65535'
fi
[[ "$name" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]+$ ]] || fail 'DB_CONTAINER must be a Docker container name'
cd "$root"

if [ "$command" = stop ]; then
  ids="$(docker container ls -aq --no-trunc --filter "name=^/${name//./[.]}$" \
    --filter "label=$owner_label=$root" --filter "label=$mode_label=start")"
  if [ -n "$ids" ]; then docker container rm -fv "$ids"; fi
  exit
fi

container=''
child=''
temp_dir=''
pending_signal=''
launching_child=false

group_is_live() {
  kill -0 -- "-$1" 2>/dev/null
}

job_is_running() {
  local pid running_jobs
  running_jobs="$(jobs -pr)"
  while IFS= read -r pid; do
    if [ "$pid" = "$1" ]; then return 0; fi
  done <<EOF
$running_jobs
EOF
  return 1
}

stop_child_group() {
  local pid=$1 attempt
  if group_is_live "$pid"; then
    kill -TERM -- "-$pid" 2>/dev/null || true
    for ((attempt = 0; attempt < 50; attempt++)); do
      if ! group_is_live "$pid"; then break; fi
      sleep 0.1
    done
    if group_is_live "$pid"; then kill -KILL -- "-$pid" 2>/dev/null || true; fi
  fi
  wait "$pid" 2>/dev/null || true
}

run_bounded() {
  local timeout=$1 stdout_path=$2 stderr_path=$3 attempt result
  shift 3
  pending_signal=''
  launching_child=true
  "$@" >"$stdout_path" 2>"$stderr_path" &
  child=$!
  launching_child=false
  if [ -n "$pending_signal" ]; then exit "$(signal_status "$pending_signal")"; fi
  for ((attempt = 0; attempt < timeout * 10; attempt++)); do
    if ! job_is_running "$child"; then break; fi
    sleep 0.1
  done
  if job_is_running "$child"; then
    stop_child_group "$child"
    child=''
    return 124
  fi
  if wait "$child"; then result=0; else result=$?; fi
  if group_is_live "$child"; then stop_child_group "$child"; fi
  child=''
  return "$result"
}

# ShellCheck does not follow the EXIT trap into this function.
# shellcheck disable=SC2329
remove_invocation_container() {
  local ids id
  ids="$(docker container ls -aq --no-trunc --filter "label=$owner_label=$root" \
    --filter "label=$invocation_label=$invocation_id")" || return 1
  if [ -n "$ids" ]; then
    while IFS= read -r id; do
      docker container rm -fv "$id" >/dev/null || return 1
    done <<<"$ids"
  fi
}

signal_status() {
  case "$1" in
    HUP) echo 129 ;;
    INT) echo 130 ;;
    TERM) echo 143 ;;
  esac
}

# ShellCheck does not follow the signal traps into this function.
# shellcheck disable=SC2329
handle_signal() {
  if [ "$launching_child" = true ]; then
    if [ -z "$pending_signal" ]; then pending_signal="$1"; fi
  else
    exit "$(signal_status "$1")"
  fi
}

# ShellCheck does not follow the EXIT trap into this function.
# shellcheck disable=SC2329
cleanup() {
  local result=$1
  trap - EXIT
  trap '' HUP INT TERM
  if [ -n "$child" ]; then
    stop_child_group "$child"
  fi
  if [ -n "$container" ] && ! docker container rm -fv "$container" >/dev/null; then
    echo "Cleanup failed for PostgreSQL container $container" >&2
    if [ "$result" -eq 0 ]; then result=1; fi
  elif [ -z "$container" ] && ! remove_invocation_container; then
    echo "Cleanup failed for PostgreSQL invocation $invocation_id" >&2
    if [ "$result" -eq 0 ]; then result=1; fi
  fi
  if [ -n "$temp_dir" ]; then rm -rf "$temp_dir"; fi
  exit "$result"
}
trap 'cleanup "$?"' EXIT
trap 'handle_signal HUP' HUP
trap 'handle_signal INT' INT
trap 'handle_signal TERM' TERM

set -m
temp_dir="$(mktemp -d "${TMPDIR:-/tmp}/checked-columns-pg.XXXXXX")"
if ! docker image inspect postgres:16 >/dev/null 2>&1; then
  pull_status=0
  run_bounded "$pull_timeout" "$temp_dir/pull.out" "$temp_dir/pull.err" \
    docker image pull postgres:16 || pull_status=$?
  if [ "$pull_status" -ne 0 ]; then
    cat "$temp_dir/pull.out" "$temp_dir/pull.err" >&2
    if [ "$pull_status" -eq 124 ]; then fail 'Timed out pulling PostgreSQL 16 image'; fi
    fail "Could not pull PostgreSQL 16 image (exit $pull_status)"
  fi
fi

create_status=0
run_bounded "$create_timeout" "$temp_dir/container-id" "$temp_dir/create.err" \
  docker container create --pull=never --name "$name" \
  --label "$owner_label=$root" --label "$invocation_label=$invocation_id" \
  --label "$mode_label=$command" --publish "127.0.0.1:$port:5432" \
  --env POSTGRES_USER=package_test --env POSTGRES_PASSWORD=package_test \
  --env POSTGRES_DB=package_test postgres:16 || create_status=$?
if IFS= read -r candidate <"$temp_dir/container-id"; then
  case "$candidate" in
    ''|*[!0123456789abcdefABCDEF]*) ;;
    *) if [ "${#candidate}" -ge 12 ] && [ "${#candidate}" -le 64 ]; then container="$candidate"; fi ;;
  esac
fi
if [ "$create_status" -ne 0 ]; then
  cat "$temp_dir/create.err" >&2
  if [ "$create_status" -eq 124 ]; then fail "Timed out creating PostgreSQL container $name"; fi
  fail "Could not create PostgreSQL container $name (exit $create_status)"
fi
if [ -z "$container" ]; then fail 'Docker did not return a container ID'; fi
docker container start "$container" >/dev/null

ready=false
for ((attempt = 0; attempt < 30; attempt++)); do
  if docker exec "$container" pg_isready -q -h 127.0.0.1 -t 1 -U package_test -d package_test; then
    ready=true
    break
  fi
  sleep 1
done
if [ "$ready" != true ]; then
  docker container logs "$container" >&2
  fail "PostgreSQL 16 failed to become ready in $name"
fi
docker exec "$container" postgres --version
echo "PostgreSQL listening on 127.0.0.1:$port ($name)"

if [ "$command" = start ]; then
  rm -rf "$temp_dir"
  temp_dir=''
  container=''
  trap - EXIT
  exit
fi

# Managed tests use only the connection settings of their container.
for variable in $(compgen -v PG); do unset "$variable"; done
export DB_CLIENT=pg DB_HOST=127.0.0.1 DB_PORT="$port"
export DB_USER=package_test DB_PASSWORD=package_test DB_DATABASE=package_test
set -m
pending_signal=''
launching_child=true
pnpm test "$@" &
child=$!
launching_child=false
if [ -n "$pending_signal" ]; then exit "$(signal_status "$pending_signal")"; fi
if wait "$child"; then result=0; else result=$?; fi
# Cleanup still owns the group if the launcher exits before its descendants.
exit "$result"
