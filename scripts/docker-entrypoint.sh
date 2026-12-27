#!/bin/sh
# Migrate first, then hand over to the server. `set -e` means a failed
# migration exits the container instead of serving against a stale schema;
# `exec` keeps node as PID 1 so it receives host stop signals directly.
set -eu
node scripts/migrate.mjs
exec "$@"
