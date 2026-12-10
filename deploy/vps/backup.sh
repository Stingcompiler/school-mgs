#!/bin/bash
# Daily backup, keeping 14 days here and, when set up, an encrypted copy off
# the server (see offsite.sh). Installed as /opt/stingacademy/bin/backup.sh.
#   db-*.dump     the database (pg_dump custom format; restore with pg_restore)
#   files-*.tgz   uploads: school logos and covers (media) and message
#                 attachments (private_media); restore with
#                 tar -xzf files-….tgz -C /opt/stingacademy
set -euo pipefail
DEST=/srv/backups/stingacademy
mkdir -p "$DEST"
chmod 700 "$DEST"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

sudo -u postgres pg_dump -Fc stingacademy > "$DEST/db-$STAMP.dump.tmp"
mv "$DEST/db-$STAMP.dump.tmp" "$DEST/db-$STAMP.dump"
chmod 600 "$DEST/db-$STAMP.dump"

tar -czf "$DEST/files-$STAMP.tgz.tmp" -C /opt/stingacademy media private_media
mv "$DEST/files-$STAMP.tgz.tmp" "$DEST/files-$STAMP.tgz"
chmod 600 "$DEST/files-$STAMP.tgz"

find "$DEST" \( -name "db-*.dump" -o -name "files-*.tgz" \) -mtime +14 -delete

# Off-server copy, once offsite.env is filled in (see offsite.sh). restic
# encrypts on this server before anything leaves it, so the storage provider
# never sees school data. A failure here fails the service (visible in
# `systemctl --failed`); the local copy above is already made.
OFFSITE=/opt/stingacademy/offsite.env
if [ -f "$OFFSITE" ]; then
  set -a; . "$OFFSITE"; set +a
  if [ -n "${RESTIC_REPOSITORY:-}" ]; then
    restic backup --quiet --host stingacademy --tag nightly \
      "$DEST/db-$STAMP.dump" /opt/stingacademy/media /opt/stingacademy/private_media
    restic forget --quiet --host stingacademy --tag nightly \
      --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune
    # Sundays: read back a tenth of the stored data to catch silent damage.
    if [ "$(date -u +%u)" = 7 ]; then restic check --quiet --read-data-subset=10%; fi
    date -u +%Y-%m-%dT%H:%M:%SZ > "$DEST/offsite-last-ok"
  fi
fi
