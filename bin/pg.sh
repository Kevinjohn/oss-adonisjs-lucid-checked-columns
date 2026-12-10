#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd -P)"
owner_label=org.kevinjohn.checked-columns.worktree
mode_label=org.kevinjohn.checked-columns.mode
invocation_label=org.kevinjohn.checked-columns.invocation
invocation_id="$$-${RANDOM}-${RANDOM}"
command="${1:-}"
recovery_id=''
if [ "$command" = consumer ]; then
  name="${DB_CONTAINER:-checked-columns-consumer-pg16}"
  port="${DB_PORT:-55453}"
else
  name="${DB_CONTAINER:-checked-columns-pg16}"
  port="${DB_PORT:-55435}"
fi

fail() { echo "$*" >&2; exit 1; }

usage() { fail 'Usage: pg.sh {start|stop [--invocation ID]|test [arguments]|consumer [arguments]}'; }
case "$command" in
  start) [ "$#" -eq 1 ] || usage ;;
  stop)
    if [ "$#" -ne 1 ]; then
      [ "$#" -eq 3 ] && [ "$2" = --invocation ] && [[ "$3" =~ ^[0-9]+-[0-9]+-[0-9]+$ ]] || usage
      recovery_id="$3"
    fi
    ;;
  test|consumer) shift ;;
  *) usage ;;
esac
if ! [[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  fail 'DB_PORT must be an integer from 1 to 65535'
fi
[[ "$name" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]+$ ]] || fail 'DB_CONTAINER must be a Docker container name'
cd "$root"

container=''
child=''
scratch=''
create_started=false
pending_status=''
changing_child=false
database_user=package_test
database_password=package_test
if [ "$command" = consumer ]; then
  random_id="$(od -An -N12 -tx1 /dev/urandom | tr -d '[:space:]')"
  database_user="consumer_$random_id"
  database_password="$(od -An -N32 -tx1 /dev/urandom | tr -d '[:space:]')"
fi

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

run_bounded() {
  local deadline=$((SECONDS + $1))
  shift
  start_child "$@"
  while job_is_running "$child"; do
    if (( SECONDS >= deadline )); then
      changing_child=true
      stop_child_group
      changing_child=false
      if [ -n "$pending_status" ]; then exit "$pending_status"; fi
      echo "Timed out running $1 ${2:-}" >&2
      return 124
    fi
    sleep 0.05
  done
  wait_for_child
}

remove_owned_containers() {
  local id
  run_bounded 5 docker container ls -aq --no-trunc --filter "label=$owner_label=$root" "$@" \
    >"$scratch/owned" || return 1
  [ -s "$scratch/owned" ] || return 2
  while IFS= read -r id; do
    run_bounded 5 docker container rm -fv "$id" >/dev/null || return 1
  done <"$scratch/owned"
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
  # Finish bounded resource cleanup on the first received signal.
  trap ':' HUP INT TERM
  trap - EXIT
  local result=$1 removed=0
  pending_status=''
  if [ -n "$child" ]; then
    changing_child=true
    stop_child_group
    changing_child=false
  fi
  if [ -n "$container" ]; then
    run_bounded 5 docker container rm -fv "$container" >/dev/null || removed=$?
  elif [ "$create_started" = true ]; then
    remove_owned_containers --filter "label=$invocation_label=$invocation_id" || removed=$?
  fi
  if [ "$removed" -ne 0 ]; then
    # Docker can finish an interrupted create after the client exits and the first search returns.
    echo "Could not confirm cleanup for PostgreSQL invocation $invocation_id." >&2
    echo "After Docker responds, run pnpm pg:stop --invocation $invocation_id from this checkout." >&2
    if [ "$result" -eq 0 ]; then result=1; fi
  fi
  if [ -n "$scratch" ] && ! rm -rf -- "$scratch"; then
    echo "Could not remove PostgreSQL launcher files for invocation $invocation_id" >&2
    if [ "$result" -eq 0 ]; then result=1; fi
  fi
  exit "$result"
}
trap 'cleanup "$?"' EXIT
trap 'handle_signal 129' HUP
trap 'handle_signal 130' INT
trap 'handle_signal 143' TERM

set -m
scratch="$(mktemp -d "${TMPDIR:-/tmp}/checked-columns-pg.XXXXXX")"
run_bounded 5 docker context inspect --format '{{.Endpoints.docker.Host}}' >"$scratch/endpoint"
IFS= read -r endpoint <"$scratch/endpoint" || fail 'Could not determine the Docker endpoint'
case "$endpoint" in
  unix://*|npipe://*) ;;
  *) fail 'A local Docker socket is required to use the published PostgreSQL loopback port' ;;
esac

if [ "$command" = stop ]; then
  stopped=0
  if [ -n "$recovery_id" ]; then
    remove_owned_containers --filter "label=$invocation_label=$recovery_id" || stopped=$?
  else
    remove_owned_containers --filter "name=^/${name//./[.]}$" \
      --filter "label=$mode_label=start" || stopped=$?
  fi
  if [ "$stopped" -eq 2 ]; then
    if [ -n "$recovery_id" ]; then
      fail "No container is visible for PostgreSQL invocation $recovery_id. Retry if Docker is still creating it."
    fi
    exit 0
  fi
  exit "$stopped"
fi

inspect_status=0
run_bounded 5 docker image inspect postgres:16 >/dev/null 2>"$scratch/inspect" || inspect_status=$?
if [ "$inspect_status" -ne 0 ]; then
  if [ "$inspect_status" -eq 124 ]; then
    cat "$scratch/inspect" >&2
    exit "$inspect_status"
  fi
  start_child docker image pull postgres:16
  if wait_for_child; then :; else
    pull_status=$?
    cat "$scratch/inspect" >&2
    exit "$pull_status"
  fi
fi

create_started=true
create_status=0
create_timeout=60
run_bounded "$create_timeout" docker container create --pull=never --name "$name" \
  --label "$owner_label=$root" --label "$invocation_label=$invocation_id" \
  --label "$mode_label=$command" --publish "127.0.0.1:$port:5432" \
  --env "POSTGRES_USER=$database_user" --env "POSTGRES_PASSWORD=$database_password" \
  --env POSTGRES_DB=package_test postgres:16 >"$scratch/created" || create_status=$?
if IFS= read -r candidate <"$scratch/created"; then
  case "$candidate" in
    ''|*[!0123456789abcdefABCDEF]*) ;;
    *) if [ "${#candidate}" -ge 12 ] && [ "${#candidate}" -le 64 ]; then container="$candidate"; fi ;;
  esac
fi
if [ "$create_status" -ne 0 ]; then
  if [ "$create_status" -eq 124 ]; then
    echo "Docker did not finish creating $name within $create_timeout seconds" >&2
  fi
  exit "$create_status"
fi
if [ -z "$container" ]; then fail 'Docker did not return a container ID'; fi
run_bounded 10 docker container start "$container" >/dev/null

ready=false
ready_deadline=$((SECONDS + 30))
while (( SECONDS < ready_deadline )); do
  if run_bounded 3 docker exec "$container" pg_isready -q -h 127.0.0.1 -t 1 -U "$database_user" -d package_test; then
    ready=true
    break
  fi
  sleep 1
done
if [ "$ready" != true ]; then
  run_bounded 5 docker container logs "$container" >&2 || true
  fail "PostgreSQL 16 failed to become ready in $name"
fi
run_bounded 5 docker exec "$container" postgres --version
echo "PostgreSQL listening on 127.0.0.1:$port ($name)"

if [ "$command" = start ]; then
  container=''
  create_started=false
  exit
fi

# Managed tests use only the connection settings of their container.
for variable in $(compgen -v PG); do unset "$variable"; done
export DB_CLIENT=pg DB_HOST=127.0.0.1 DB_PORT="$port"
export DB_USER="$database_user" DB_PASSWORD="$database_password" DB_DATABASE=package_test
result=0
if [ "$command" = consumer ]; then
  export CONSUMER_PG_MANAGED=1
  start_child pnpm test:consumer "$@"
else
  start_child pnpm test "$@"
fi
if wait_for_child; then :; else result=$?; fi
# Cleanup still owns the group if the launcher exits before its descendants.
exit "$result"
