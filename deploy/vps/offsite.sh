#!/bin/bash
# Off-server backups. Run as root from a checkout of deploy/vps; safe to run
# again at any time:
#
#   sudo ./offsite.sh
#
# 1. Installs restic and the current backup.sh.
# 2. First run: writes /opt/stingacademy/offsite.env (root only) with empty
#    values and stops. Its owner fills it in by hand; nobody else should.
# 3. Once filled in: prepares the storage if new, sends a first copy, then
#    restores the latest copy into a throwaway database to prove it reads.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
BASE=/opt/stingacademy
OFFSITE=$BASE/offsite.env

command -v restic >/dev/null || { apt-get update -q && apt-get install -y -q restic; }
install -o root -g root -m 755 "$HERE/backup.sh" "$BASE/bin/"

if [ ! -f "$OFFSITE" ]; then
  umask 077
  cat > "$OFFSITE" <<'ENV'
# Off-server backup (read by /opt/stingacademy/bin/backup.sh). Root only.
#
# Storage: an S3-compatible bucket at a provider other than this server's,
# e.g. Backblaze B2 or Cloudflare R2. Give the key access to that one bucket.
#   Backblaze B2:  s3:https://s3.<region>.backblazeb2.com/<bucket>/sabouramogran
#   Cloudflare R2: s3:https://<account-id>.r2.cloudflarestorage.com/<bucket>/sabouramogran
RESTIC_REPOSITORY=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
# The encryption passphrase. Keep a copy OFF this server (a password
# manager): if the server is lost, the backup cannot be read without it.
RESTIC_PASSWORD=
ENV
  chmod 600 "$OFFSITE"
  echo "Wrote $OFFSITE. Fill it in (sudo nano $OFFSITE), then run this again."
  exit 0
fi

set -a; . "$OFFSITE"; set +a
for v in RESTIC_REPOSITORY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY RESTIC_PASSWORD; do
  [ -n "${!v:-}" ] || { echo "$v is empty in $OFFSITE; fill it in and run this again." >&2; exit 1; }
done

if ! restic cat config >/dev/null 2>&1; then
  echo "Preparing the storage (first time)"
  restic init --quiet
fi

echo "Sending a copy now"
systemctl start stingacademy-backup.service

echo "Restoring the latest copy into a throwaway database"
WORK=$(mktemp -d /tmp/offsite-check.XXXXXX)
CHECK_DB=stingacademy_restore_check
cleanup() { rm -rf "$WORK"; sudo -u postgres dropdb --if-exists "$CHECK_DB" 2>/dev/null || true; }
trap cleanup EXIT
restic restore latest --host stingacademy --tag nightly --target "$WORK" --quiet
DUMP=$(find "$WORK" -name 'db-*.dump' | head -1)
[ -n "$DUMP" ] || { echo "No database dump in the latest copy." >&2; exit 1; }
chmod 755 "$WORK"; chmod -R a+rX "$WORK"
sudo -u postgres dropdb --if-exists "$CHECK_DB" 2>/dev/null
sudo -u postgres createdb "$CHECK_DB"
sudo -u postgres pg_restore --no-owner --no-privileges -d "$CHECK_DB" "$DUMP"
SCHOOLS=$(sudo -u postgres psql -Atd "$CHECK_DB" -c 'SELECT count(*) FROM school_school')
FILES=$(find "$WORK" -path '*media*' -type f | wc -l | tr -d ' ')
echo "Restore check passed: $SCHOOLS schools in the database, $FILES uploaded files."
restic snapshots --host stingacademy --compact | tail -n 4
