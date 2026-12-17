# Bunnyon.top

Vercel serves the [video-only Stream Test](STREAM-TEST.md) at `/`. No iPad app is required. The old gateway remains in Git for rollback and is not deployed.

## Previous gateway setup (archived)

The Windows screen and controls appear **inside the Vercel page**. Vercel serves only the viewer. The actual RDP session runs between a private gateway at home and Windows Pro, using Apache Guacamole. No Chrome Remote Desktop, Google account, or open internet-facing RDP port is required.

## Set it up in this order

1. **Deploy the viewer to Vercel.** Import the repository root with the included `vercel.json`. No build step or Vercel secrets are needed. Copy the exact URL, including `https://` but without a trailing slash or path. The repository and viewer can be public; neither contains your PC's address, credentials, or device rules.
2. **Set up the gateway at your Windows Pro PC.** Follow [gateway/README.md](gateway/README.md) for the one-time Windows Remote Desktop, Docker Desktop, and Guacamole setup. Use your exact Vercel origin when prompted. Use the built-in Windows Remote Desktop service with Network Level Authentication. Do not forward RDP through your router.
3. **Allow just one device.** Apply the [one-device access policy](gateway/README.md#lock-it-to-one-viewing-device) before turning on the private HTTPS gateway. Use Tailscale on the home PC and the one computer or phone you'll use to control it. Use Tailscale **Serve**, never Funnel.
4. **Open the Vercel link on the approved device.** Paste your own gateway’s HTTPS address, tap Connect, and use the sign-in form in the private remote frame. Select your Windows connection there. Keep the home PC awake and connected. Test during setup before relying on the connection away from home.

The viewer never collects your gateway or Windows password. If you choose to remember the gateway, its address stays in that browser. Only the enrolled device may reach the gateway, and it still needs the Guacamole and Windows logins. The saved address is just a convenience, not a login. Screen and control traffic bypass Vercel. The Vercel viewer cannot verify that you reached the Windows desktop just because the frame opened.

On a phone, tap the remote view to interact. Guacamole supports touch gestures and an on-screen keyboard; see [Guacamole’s mobile controls](https://guacamole.apache.org/doc/gug/using-guacamole.html). If Safari blocks the embedded sign-in, open the same gateway in a top-level tab to test whether it works independently. Do not disable Safari security or make the gateway public to fix embedding. Some mobile or managed browsers may still block embedded access.

Windows setup: [Microsoft Remote Desktop](https://support.microsoft.com/en-us/windows/experience/connectivity-networking/how-to-use-remote-desktop) · [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve).
