# Two-factor sign-in for the private Windows gateway

This adds a time-based six-digit code to the existing Guacamole password. The codes are checked by Apache Guacamole on the home PC, not by Vercel. No Google account is required: use any trusted authenticator that supports standard TOTP. Keep the setup QR and codes out of GitHub, Vercel, and chat.

This is optional and doesn't change how a device reaches the gateway. Keep the private network configuration in the [gateway guide](README.md). This overlay does not open ports, change DNS, remove Tailscale, relax the existing browser-origin checks, or enable anonymous access. Do not use it to make the RDP service public.

## Turn it on locally

From the `gateway` folder on your home PC, after following the base setup:

```powershell
docker compose -f compose.yaml -f compose.mfa.yaml config --quiet
docker compose -f compose.yaml -f compose.mfa.yaml up -d
```

Use both `-f` options on subsequent Compose operations so the two-factor setting remains active. The overlay does not replace the PostgreSQL volume or Windows credentials.

1. On a trusted, already approved device, open the **private gateway's own HTTPS address** in a top-level tab. Sign in as `pc-owner` with the existing Guacamole password.
2. On first login, enroll with the QR code and enter a generated six-digit code. Do this before relying on the connection away from home. Keep the QR code or seed private and arrange a secure recovery method in your authenticator.
3. Sign out and open a fresh private browsing window on the approved device. Confirm your password alone can't open the desktop, that a current code completes sign-in, and that your Windows credentials are still required to start the Windows session.

If enabling the extension or renewing containers, end any previously open sessions before checking that a fresh login asks for a code. Leave the network restriction enabled. If you lose your authenticator, recover locally on the PC; do not expose the gateway as a shortcut. See the [Guacamole 1.6 TOTP manual](https://guacamole.apache.org/doc/1.6.0/gug/totp-auth.html).
