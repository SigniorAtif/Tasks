#!/usr/bin/env bash
# Proves that a backup can be restored, on a laptop with Docker:
#
#   deploy/restore-drill.sh FILE.sql.gz.age KEY_FILE
#
# It decrypts the file, restores it into a new, empty Postgres in a throwaway container,
# and prints how many rows each table has. The container is removed at the end, and nothing
# decrypted is written to disk.

set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <backup.sql.gz.age> <age key file>" >&2
  exit 2
fi
readonly file=$1 key=$2
readonly name=tasks-restore-drill
image=$(sed -n 's/^ *image: \(postgres:.*\)$/\1/p' "$(dirname "$0")/compose.prod.yaml")
readonly image

trap 'docker rm --force --volumes "$name" > /dev/null 2>&1' EXIT
# In memory, so the data is gone with the container.
docker run --detach --name "$name" --tmpfs /var/lib/postgresql --env POSTGRES_USER=tasks \
  --env POSTGRES_DB=tasks --env POSTGRES_HOST_AUTH_METHOD=trust --network none "$image" > /dev/null
psql() { docker exec --interactive "$name" psql --username=tasks --dbname=tasks --quiet --set ON_ERROR_STOP=1 "$@"; }

# The image starts Postgres once to set it up, and again for real. Only the second one
# listens on TCP.
for _ in $(seq 60); do
  docker exec "$name" pg_isready --quiet --host=127.0.0.1 --username=tasks && break
  sleep 0.5
done

started=$SECONDS
# A dump holds one database. Logins belong to the whole server, so a new one needs them
# first (migrations 0002 and 0010 made them). The next deploy sets tasks_api's password.
psql << 'SQL'
create role tasks_app nologin;
create role tasks_api;
grant tasks_app to tasks_api with inherit false, set true;
SQL
age --decrypt --identity "$key" "$file" | gunzip | psql > /dev/null
echo "restored in $((SECONDS - started)) s"

psql --tuples-only --no-align --field-separator=' ' << 'SQL'
select table_schema || '.' || table_name,
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', table_schema, table_name), false, true, '')))[1]
from information_schema.tables
where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
order by 1;
SQL
