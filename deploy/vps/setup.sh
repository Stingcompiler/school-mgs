#!/bin/bash
# One-time server setup for Sting Academy on the shared VPS. Idempotent: safe
# to run again. Run as root from a checkout of deploy/vps:
#
#   sudo ./setup.sh "<deploy public key line>"
#
# Creates the app user, the deploy user (key limited to `deploy <commit>`),
# the PostgreSQL role and database, /opt/stingacademy/env with generated
# secrets (never printed), the systemd service and backup timer, and the
# Caddy site. The app starts with the first deploy.
set -euo pipefail

DEPLOY_KEY="${1:?usage: setup.sh '<ssh public key>'}"
HERE="$(cd "$(dirname "$0")" && pwd)"
BASE=/opt/stingacademy
HOSTS=sabouramogran.stingdev.pro,sabouramogran.com,stingacademy.stingdev.pro,stingacademy.51-161-178-11.sslip.io

id stingacademy >/dev/null 2>&1 || useradd --system --home-dir "$BASE" --shell /usr/sbin/nologin stingacademy
id stingacademy-deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash stingacademy-deploy

install -d -o root -g root -m 755 "$BASE" "$BASE/bin" "$BASE/releases"
# Uploads outlive releases; the app writes them, Caddy reads them.
install -d -o stingacademy -g stingacademy -m 755 "$BASE/media"
# Message attachments: readable by the app only, never served by Caddy.
install -d -o stingacademy -g stingacademy -m 700 "$BASE/private_media"
install -o root -g root -m 755 "$HERE/receive-release" "$HERE/deploy-entry" "$HERE/backup.sh" "$BASE/bin/"

# Database and secrets: generated here, written only to the env file.
if [ ! -f "$BASE/env" ]; then
  DB_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')
  SECRET=$(python3 -c 'import secrets; print(secrets.token_urlsafe(50))')
  sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'stingacademy') THEN
    CREATE ROLE stingacademy LOGIN PASSWORD '$DB_PASSWORD';
  ELSE
    ALTER ROLE stingacademy PASSWORD '$DB_PASSWORD';
  END IF;
END \$\$;
SQL
  sudo -u postgres psql -Atc "SELECT 1 FROM pg_database WHERE datname='stingacademy'" | grep -q 1 \
    || sudo -u postgres createdb -O stingacademy stingacademy
  umask 027
  cat > "$BASE/env" <<ENV
DEBUG=false
SECRET_KEY=$SECRET
DATABASE_URL=postgres://stingacademy:$DB_PASSWORD@127.0.0.1:5432/stingacademy
SITE_HOSTS=$HOSTS
MEDIA_ROOT=$BASE/media
SITE_URL=https://sabouramogran.stingdev.pro
TRUST_X_FORWARDED_PROTO=true
# Password reset email (see docs): EMAIL_HOST=… EMAIL_PORT=587 EMAIL_HOST_USER=… EMAIL_HOST_PASSWORD=… DEFAULT_FROM_EMAIL=…
ENV
  chown root:stingacademy "$BASE/env"
  chmod 640 "$BASE/env"
fi

# Deploy user: one key, one command, one sudo rule.
install -d -o stingacademy-deploy -g stingacademy-deploy -m 700 /home/stingacademy-deploy/.ssh
echo "command=\"$BASE/bin/deploy-entry\",restrict $DEPLOY_KEY" > /home/stingacademy-deploy/.ssh/authorized_keys
chown stingacademy-deploy:stingacademy-deploy /home/stingacademy-deploy/.ssh/authorized_keys
chmod 600 /home/stingacademy-deploy/.ssh/authorized_keys
SUDOERS=/etc/sudoers.d/stingacademy-deploy
echo "stingacademy-deploy ALL=(root) NOPASSWD: $BASE/bin/receive-release" > "$SUDOERS.tmp"
chmod 440 "$SUDOERS.tmp"
visudo -cf "$SUDOERS.tmp" >/dev/null && mv "$SUDOERS.tmp" "$SUDOERS"

install -m 644 "$HERE/stingacademy-web.service" "$HERE/stingacademy-backup.service" \
  "$HERE/stingacademy-backup.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable stingacademy-web.service >/dev/null
systemctl enable --now stingacademy-backup.timer >/dev/null

# Caddy: validate the whole config before reloading, restore on failure.
SITE=/etc/caddy/sites.d/stingacademy.caddy
[ -f "$SITE" ] && cp "$SITE" "$SITE.previous"
install -m 644 "$HERE/stingacademy.caddy" "$SITE"
if caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
  systemctl reload caddy
else
  echo "caddy config invalid; restoring" >&2
  if [ -f "$SITE.previous" ]; then mv "$SITE.previous" "$SITE"; else rm -f "$SITE"; fi
  exit 1
fi
echo "setup done"
