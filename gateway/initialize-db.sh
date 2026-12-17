#!/bin/sh
# Postgres' entrypoint sources non-executable init scripts. Work in a
# subshell so settings never leak back into the official entrypoint.
(
    set -eu
    test -s /schema/001-create-schema.sql
    PRIVATE_PC_APP_PASSWORD="$(cat /run/secrets/guacamole_db_password)"
    PRIVATE_PC_OWNER_SALT="$(cat /run/secrets/owner_salt)"
    PRIVATE_PC_OWNER_HASH="$(cat /run/secrets/owner_hash)"
    for v in "$PRIVATE_PC_APP_PASSWORD" "$PRIVATE_PC_OWNER_SALT" "$PRIVATE_PC_OWNER_HASH"; do
        if ! printf '%s\n' "$v" | grep -Eq '^[a-f0-9]{64}$'; then
            echo "Invalid Private PC gateway bootstrap secret format." >&2
            exit 1
        fi
    done
    export PRIVATE_PC_APP_PASSWORD PRIVATE_PC_OWNER_SALT PRIVATE_PC_OWNER_HASH
    # Neither the application role nor the Guacamole webapp runs as postgres.
    # Only 001-create-schema.sql is loaded, never 002-create-admin-user.sql.
    psql -X -v ON_ERROR_STOP=1 --single-transaction \
        --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" \
        -f /schema/001-create-schema.sql -f /init/create-owner.sql
)
