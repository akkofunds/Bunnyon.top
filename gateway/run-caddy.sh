#!/bin/sh
set -eu
dns='[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
if ! printf '%s\n' "${GATEWAY_HOST:-}" | grep -Eq "^$dns\.$dns\.ts\.net$"; then
    echo "GATEWAY_HOST must be the exact private Tailscale Serve DNS name." >&2
    exit 1
fi
if ! printf '%s\n' "${VIEWER_ORIGIN:-}" | grep -Eq "^https://($dns\.)+$dns$"; then
    echo "VIEWER_ORIGIN must be one exact HTTPS viewer origin, without path or port." >&2
    exit 1
fi
if [ -n "${PREVIEW_ORIGIN:-}" ] &&
    ! printf '%s\n' "$PREVIEW_ORIGIN" | grep -Eq "^https://($dns\.)+chatgpt\.site$"; then
    echo "PREVIEW_ORIGIN must be one explicit HTTPS chatgpt.site origin." >&2
    exit 1
fi
# grep is line-based. Do not admit multiline values even if one line matches.
for value in "$GATEWAY_HOST" "$VIEWER_ORIGIN" "${PREVIEW_ORIGIN:-}"; do
    case "$value" in *[!a-z0-9:/.-]*)
        echo "Unexpected characters in a Private PC gateway hostname or origin." >&2
        exit 1;;
    esac
done
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
