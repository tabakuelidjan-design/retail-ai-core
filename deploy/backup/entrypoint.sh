#!/bin/sh
# A Railway volume is mounted as root: prepare /backups for the unprivileged user, then drop every privilege before Node starts.
set -eu
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${NORDLA_BACKUP_DIR:-/backups}"
  case "${NORDLA_BACKUP_DIR:-/backups}" in /backups|/backups/*) chown -R node:node "${NORDLA_BACKUP_DIR:-/backups}" ;; *) echo "entrypoint: NORDLA_BACKUP_DIR must be under /backups" >&2; exit 1 ;; esac
  exec setpriv --reuid=node --regid=node --init-groups --no-new-privs --inh-caps=-all --bounding-set=-all -- "$@"
fi
exec "$@"
