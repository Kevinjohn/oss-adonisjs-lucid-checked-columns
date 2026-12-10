#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd -P)"
name="${DB_CONTAINER:-checked-columns-pg16}"
port="${DB_PORT:-55435}"
owner_label=org.kevinjohn.checked-columns.worktree
mode_label=org.kevinjohn.checked-columns.mode
invocation_label=org.kevinjohn.checked-columns.invocation
invocation_id="$$-${RANDOM}-${RANDOM}"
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
create_output=''
pending_status=''
changing_child=false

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
  local pid=$child attempt still_present=true
  [ -n "$pid" ] || return 0
  if group_is_live "$pid"; then
    kill -TERM -- "-$pid" 2>/dev/null || true
    for ((attempt = 0; attempt < 50; attempt++)); do
      if ! group_is_live "$pid"; then
        still_present=false
        break
      fi
      sleep 0.1
    done
    if [ "$still_present" = true ]; then kill -KILL -- "-$pid" 2>/dev/null || true; fi
  fi
  wait "$pid" 2>/dev/null || true
  child=''
}

start_child() {
  changing_child=true
  "$@" &
  child=$!
  changing_child=false
  if [ -n "$pending_status" ]; then exit "$pending_status"; fi
}

wait_for_child() {
  local status=0
  wait "$child" || status=$?
  changing_child=true
  stop_child_group
  changing_child=false
  if [ -n "$pending_status" ]; then exit "$pending_status"; fi
  return "$status"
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

# ShellCheck does not follow the signal traps into this function.
# shellcheck disable=SC2329
handle_signal() {
  if [ "$changing_child" = true ]; then
    if [ -z "$pending_status" ]; then pending_status="$1"; fi
  else
    exit "$1"
  fi
}

# ShellCheck does not follow the EXIT trap into this function.
# shellcheck disable=SC2329
cleanup() {
  local result=$1
  trap - EXIT
  trap '' HUP INT TERM
  if [ -n "$child" ]; then
    changing_child=true
    stop_child_group
    changing_child=false
  fi
  if [ -n "$container" ] && ! docker container rm -fv "$container" >/dev/null; then
    echo "Cleanup failed for PostgreSQL container $container" >&2
    if [ "$result" -eq 0 ]; then result=1; fi
  elif [ -z "$container" ] && ! remove_invocation_container; then
    echo "Cleanup failed for PostgreSQL invocation $invocation_id" >&2
    if [ "$result" -eq 0 ]; then result=1; fi
  fi
  if [ -n "$create_output" ] && ! rm -f -- "$create_output"; then
    echo "Could not remove PostgreSQL create output for invocation $invocation_id" >&2
    if [ "$result" -eq 0 ]; then result=1; fi
  fi
  exit "$result"
}
trap 'cleanup "$?"' EXIT
trap 'handle_signal 129' HUP
trap 'handle_signal 130' INT
trap 'handle_signal 143' TERM

set -m
if ! docker image inspect postgres:16 >/dev/null 2>&1; then
  start_child docker image pull postgres:16
  if wait_for_child; then :; else exit $?; fi
fi

create_output="$(mktemp "${TMPDIR:-/tmp}/checked-columns-pg-create.XXXXXX")"
create_status=0
start_child docker container create --pull=never --name "$name" \
  --label "$owner_label=$root" --label "$invocation_label=$invocation_id" \
  --label "$mode_label=$command" --publish "127.0.0.1:$port:5432" \
  --env POSTGRES_USER=package_test --env POSTGRES_PASSWORD=package_test \
  --env POSTGRES_DB=package_test postgres:16 >"$create_output"
create_timed_out=false
for ((attempt = 0; attempt < create_timeout * 10; attempt++)); do
  if ! job_is_running "$child"; then break; fi
  sleep 0.1
done
if job_is_running "$child"; then
  create_timed_out=true
  changing_child=true
  stop_child_group
  changing_child=false
  if [ -n "$pending_status" ]; then exit "$pending_status"; fi
fi
if [ "$create_timed_out" = true ]; then
  create_status=124
elif wait_for_child; then
  create_status=0
else
  create_status=$?
fi
if IFS= read -r candidate <"$create_output"; then
  case "$candidate" in
    ''|*[!0123456789abcdefABCDEF]*) ;;
    *) if [ "${#candidate}" -ge 12 ] && [ "${#candidate}" -le 64 ]; then container="$candidate"; fi ;;
  esac
fi
if [ "$create_status" -ne 0 ]; then
  if [ "$create_timed_out" = true ]; then
    echo "Docker did not finish creating $name within $create_timeout seconds" >&2
  fi
  exit "$create_status"
fi
if [ -z "$container" ]; then fail 'Docker did not return a container ID'; fi
rm -f -- "$create_output"
create_output=''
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
  container=''
  trap - EXIT
  exit
fi

# Managed tests use only the connection settings of their container.
for variable in $(compgen -v PG); do unset "$variable"; done
export DB_CLIENT=pg DB_HOST=127.0.0.1 DB_PORT="$port"
export DB_USER=package_test DB_PASSWORD=package_test DB_DATABASE=package_test
result=0
start_child pnpm test "$@"
if wait_for_child; then :; else result=$?; fi
# Cleanup still owns the group if the launcher exits before its descendants.
exit "$result"
