#!/bin/bash
# Daily database backup, keeping 14 days. Installed as /opt/stingacademy/bin/backup.sh.
set -euo pipefail
DEST=/srv/backups/stingacademy
mkdir -p "$DEST"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
sudo -u postgres pg_dump -Fc stingacademy > "$DEST/db-$STAMP.dump.tmp"
mv "$DEST/db-$STAMP.dump.tmp" "$DEST/db-$STAMP.dump"
chmod 600 "$DEST/db-$STAMP.dump"
find "$DEST" -name 'db-*.dump' -mtime +14 -delete
