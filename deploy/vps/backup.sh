#!/bin/bash
# Daily backup, keeping 14 days. Installed as /opt/stingacademy/bin/backup.sh.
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
