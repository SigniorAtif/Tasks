#!/usr/bin/env bash
# Sends an encrypted dump of the database to Cloudflare R2, away from this box:
#
#   ~/tasks/backup.sh          (tasks-backup.timer runs it every night)
#
# The dump is encrypted with `age` for a public key. The private key is never on this box,
# so whoever breaks in here, or into the bucket, can't read older backups.
#
# Every night's dump goes to daily/. Sunday's also goes to weekly/, and the 1st's to
# monthly/. Each folder keeps its newest few. Nothing is deleted unless today's dump has
# arrived first.
#
# It needs `age` and `rclone`, and in .env: BACKUP_AGE_RECIPIENT, R2_ENDPOINT, R2_BUCKET,
# R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY.

set -euo pipefail
umask 077

log() { printf '%s backup: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() {
  log "FAILED: $*"
  exit 1
}
compose() { docker compose -f compose.prod.yaml "$@"; }

cd "$(dirname "$0")"
[[ -f .env ]] || die "no .env next to this script"
# Reads KEY=value from .env, like deploy.sh. A variable that's already set wins (for tests).
setting() {
  local value=${!1:-}
  [[ -n $value ]] || value=$(sed -n "s/^$1=//p" .env | tail -n 1)
  [[ -n $value ]] || die "$1 isn't set in .env"
  printf '%s' "$value"
}

recipient=$(setting BACKUP_AGE_RECIPIENT)
bucket=$(setting R2_BUCKET)
# rclone reads a storage named "r2" from these, so there's no second file with secrets.
RCLONE_CONFIG_R2_ENDPOINT=$(setting R2_ENDPOINT)
RCLONE_CONFIG_R2_ACCESS_KEY_ID=$(setting R2_ACCESS_KEY_ID)
RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=$(setting R2_SECRET_ACCESS_KEY)
export RCLONE_CONFIG_R2_ENDPOINT RCLONE_CONFIG_R2_ACCESS_KEY_ID RCLONE_CONFIG_R2_SECRET_ACCESS_KEY
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare
# The key may only touch this one bucket, so rclone mustn't try to look at or create it.
export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true RCLONE_CONFIG=/dev/null

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
name="tasks-$(date -u +%Y%m%dT%H%M%SZ).sql.gz.age"

# ---- 1. Dump and encrypt ---------------------------------------------------------------
compose exec -T db pg_dump --username=tasks --dbname=tasks < /dev/null | gzip > "$work/dump.sql.gz" ||
  die "pg_dump failed"
# pg_dump writes this line last. Without it the dump was cut off.
[[ $(gunzip -c "$work/dump.sql.gz" | tail -n 10) == *'PostgreSQL database dump complete'* ]] ||
  die "the dump isn't complete"
age --recipient "$recipient" --output "$work/$name" "$work/dump.sql.gz" || die "couldn't encrypt"

# ---- 2. Send ---------------------------------------------------------------------------
folders=(daily)
[[ $(date -u +%u) == 7 ]] && folders+=(weekly)
[[ $(date -u +%d) == 01 ]] && folders+=(monthly)
size=$(stat -c %s "$work/$name")
for folder in "${folders[@]}"; do
  rclone copyto "$work/$name" "r2:$bucket/$folder/$name" || die "couldn't send it to $folder/"
  # Ask the bucket, instead of trusting that the upload went well.
  arrived=$(rclone lsf --format s "r2:$bucket/$folder/$name") || die "couldn't check $folder/"
  [[ $arrived == "$size" ]] || die "$folder/$name has ${arrived:-no} bytes there, and $size here"
done

# ---- 3. Forget the oldest --------------------------------------------------------------
# By number and not by age: if backups stop for a month, the old ones stay.
keep() {
  rclone lsf --files-only --include 'tasks-*.sql.gz.age' "r2:$bucket/$1/" | sort -r |
    tail -n "+$(($2 + 1))" | while read -r old; do
    rclone deletefile "r2:$bucket/$1/$old"
  done
}
for folder in "${folders[@]}"; do
  case $folder in
    daily) keep daily 14 ;;
    weekly) keep weekly 8 ;;
    monthly) keep monthly 6 ;;
  esac
done

log "sent $name ($size bytes) to ${folders[*]}"
