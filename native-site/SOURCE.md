# Bunny’s Moonlight Web native-viewer preview

The Windows host is the original [Moonlight Web v0.5.1](https://github.com/linckosz/moonlight-web/releases/tag/v0.5.1) application, not the previous Bunny helper. The browser bootstrap in this directory is based on the [v0.5.1 corresponding source](https://github.com/linckosz/moonlight-web/tree/v0.5.1/bootstrap), copyright Bruno Martin (GPLv3). See LICENSE. The modified source is served as readable JavaScript from this directory.

Bunny-specific modifications: a tag entry form, root-path routing and restrictive CSP on Vercel, plus the explicit Moonlight Web public rendezvous and STUN endpoints in `v1/tunnel.js` and the matching service-worker response policy in `sw.js`. The signed identity handshake, host's PIN validation, remembered-device lifetime, revocation and official interface digest enforcement were not changed. The v0.5.1 digest list is byte-for-byte upstream. Vercel serves static files; the original Moonlight Web service introduces the browser and the Windows host directly. Bunny does not relay the PIN or media.

## Preview test

1. Start the official Windows app. Open its **local** `/admin` page and confirm its viewer link already works over the Internet if that is the intended use. Internet Access changes the PC's network reachability; decide whether to enable it on the PC. Do not expose the local admin page, paste an admin key, or disable Windows protections.
2. On the Vercel **preview**, paste only the 26-character tag from the viewer link, or append it as `/<tag>`. Use the one-time code in the native viewer and choose to remember this browser. Never send the code or host key in chat.
3. Close the browser, reopen the same preview URL, and confirm the remembered device reconnects. Check a separate browser profile still needs a code. Revocation and expiry remain controlled by the Windows host. The PC must be online, awake, and have the native host running.
4. Only after successful pairing, close/reopen, and an away-from-home test, consider promoting this branch. The preview origin and the production origin do not share pairing. The alternative uses a root-scoped service worker; it replaces the legacy viewer when promoted. Do not merge this preview into production before those checks. Existing legacy code stays in the repository and `vercel.legacy.json` records its original deploy settings.

This is intentionally pinned to the v0.5.1 interface allowlist. If the Windows application serves a different version the preview may fail closed until a compatible official list is added. Neither a host installation nor any change to its Internet settings is performed by this preview.
