# Private Windows desktop gateway

This runs on **your Windows Pro PC**. Vercel hosts the viewer frame only. Your approved device connects directly to the PC’s private Tailscale hostname, authenticates to Apache Guacamole, then signs in to Windows. There is no relay through Vercel and no credential in Vercel.

**Separate trust layers:** device-specific Tailscale access, a random Guacamole password, and a Windows logon with Network Level Authentication (NLA). The browser connects with HTTPS/WSS; port 3389 is never published by Docker or Tailscale Serve.

## 1. Prepare the home PC and the viewing device

- On your own Windows 11 Pro (or Enterprise) PC, install and start [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/) in Linux container mode. Use a supported current release with Docker Engine **28+** and Compose **2.33.1+**. Engine versions before 28 have a [known caveat for loopback published ports](https://docs.docker.com/engine/network/port-publishing/). Keep the PC awake and online while connecting.
- Install [Tailscale on Windows](https://tailscale.com/docs/install/windows) on the home PC and [Tailscale for the viewing device](https://tailscale.com/download) on the computer or phone you plan to use. Sign in to your own tailnet on both, and enable MagicDNS. Serve uses a trusted TLS certificate; if prompted, approve HTTPS for the tailnet in Tailscale. The certificate’s hostname can appear in public certificate transparency records; the service itself stays private.
- Before starting Serve, [lock it to one viewing device](#lock-it-to-one-viewing-device). Never enable Funnel, router port forwarding, or public RDP.
- Follow [Microsoft’s Remote Desktop guidance](https://support.microsoft.com/en-us/windows/experience/connectivity-networking/how-to-use-remote-desktop). Enable RDP only on your own PC and keep NLA required. Use a password-protected, preferably non-administrator Windows account allowed to use RDP. A Windows Hello PIN is not the RDP account password. In Windows Defender Firewall, scope TCP 3389 to the actual Docker Desktop local backend path. Verify that other LAN and internet devices cannot reach 3389 and do not leave a broad inbound rule enabled. Docker Desktop can use different local source addresses across systems; don’t guess a broad IP range just to get a connection working. This kit makes **no** Windows or firewall changes.
- Do not store this repository checkout in a shared or cloud-synced folder. It will hold generated local DB secrets. Run the reviewed PowerShell script locally under your normal execution policy.

### Lock it to one viewing device

1. In the [Tailscale Machines console](https://login.tailscale.com/admin/machines), get the Tailscale IPv4 and IPv6 addresses for the home PC and the **one** computer or phone you'll use to view it. Don't use your Wi-Fi/public IP or share device addresses in GitHub. If you want this to work only from your computer, do not authorize your phone.
2. Use [device-policy.example.hujson](device-policy.example.hujson) as a template in Tailscale's [Access Controls](https://login.tailscale.com/admin/acls). Replace all four example addresses with the device addresses from step 1. The only rule for the PC should allow the chosen viewing device to reach the home PC on **TCP 443**, not RDP port 3389. Apply this whole minimal policy only on a dedicated tailnet where it won't break other services. On a shared tailnet, review existing grants and legacy ACLs: **both are additive**, so remove or narrow any rule that also allows other devices to reach the PC on TCP 443. A more specific rule doesn't override a broad one. If you can't confirm this, do not start Serve. See [Tailscale's grants syntax](https://tailscale.com/docs/reference/syntax/grants).
3. After starting Serve, confirm the approved device can reach the gateway. Check from an unapproved device on the tailnet if available (including one signed into the same account), and check from a device not connected to your tailnet. Neither should load the gateway login. If an unapproved device can reach it, turn off the Serve root and fix the policy before using remote access. When replacing or removing a viewing device, remove its grant or update it with the new trusted device's addresses.

## 2. Start the gateway

In this **gateway** folder on the Windows PC, in PowerShell:

```powershell
.\Initialize-Gateway.ps1 -ViewerOrigin https://your-exact-project.vercel.app
docker compose up -d
docker compose ps
tailscale serve --bg 38480
tailscale serve status
```

Use the exact HTTPS viewer origin shown in its address bar. A trusted custom Vercel domain works too. No wildcard, path, or port. For a separate controlled preview, pass `-PreviewOrigin https://your-exact-assigned-site.chatgpt.site` in the first command. **Every ancestor must be allowed**: if a ChatGPT preview is itself inside another origin, use it as a top-level page instead of allowing a broad parent. To change either allowed origin later, edit only the matching field in local `.env` and run `docker compose up -d --force-recreate caddy`.

The initializer prints the one-time random password for `pc-owner` on the local terminal. Save it to a password manager; do not paste it into chat, a command, or Vercel. The stock Guacamole default-user SQL is **never run**. This kit starts Guacamole only after PostgreSQL confirms a one-time transaction created the official schema and the uniquely secured owner. It does not overwrite an existing local configuration.

[Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) listens only on **127.0.0.1:38480** on the host; access it in a browser through the private **HTTPS/Tailscale Serve** URL, not the loopback port. PostgreSQL, guacd and Guacamole have no host-published ports. Do not change this. Caddy retains upstream CSP directives except `frame-ancestors`, allows only its own origin and configured viewer origin(s) to frame it, and does not turn off Guacamole authentication, change cookies, or enable cross-origin API access. Use the `https://…ts.net/` **root URL** printed by [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve), including the trailing slash.

On a PC already using Serve for another app, inspect `tailscale serve status` first and avoid replacing an existing root service without intending to. Do not use any Funnel command. Keep the tailnet and both approved viewer origins under your control.

## 3. Add your Windows connection

1. While connected to the tailnet, open the full private HTTPS gateway URL in a browser tab. Sign in there as `pc-owner` with your generated password.
2. In Guacamole, open **Settings → Connections → New Connection**. Enter a name you recognize, choose **RDP** and set **Hostname** to `host.docker.internal` (Docker Desktop’s Windows host alias) and **Port** to **3389**.
3. Under authentication, set **Security mode** to **NLA**. **Leave Windows username/password empty** so the official Guacamole client prompts you directly. Leave file transfer, drive, printer and clipboard redirection off unless you explicitly need them. For clipboard, check both **Disable copying** and **Disable pasting** to keep transfers off.
4. Use normal certificate validation or pin the **Windows RDP listener’s certificate** with **Certificate fingerprints** (`sha256:<hex>` for the SHA-256 DER fingerprint). Obtain or confirm it **locally on the PC** from the actual certificate bound to Remote Desktop, not from an unverified remote prompt. If you choose **Trust on First Use**, establish the first trusted connection locally on your controlled PC/network, and reverify after guacd/container recreation or any certificate change. Do not enable **Ignore server certificate**. See [Guacamole RDP security parameters](https://guacamole.apache.org/doc/1.6.0/gug/configuring-guacamole.html#rdp).
5. Verify the connection from the private gateway’s top-level tab first, then enter the gateway root URL in your viewer. Connect Tailscale on the approved viewing device before opening the viewer. For browser versions that block cross-site iframe authentication, storage or local network requests, **open the private gateway in its own tab**. Don’t lower your browser’s cross-site protections.
6. Guacamole and Windows separately ask for their own passwords. Enter them only on the HTTPS gateway itself. A Windows RDP session may lock the physical console; this is not a mirror of the physical console.

## Local checks and stopping

- To validate the files without starting: `docker compose config --quiet`.
- If startup fails, check `docker compose ps` and locally inspect the relevant service logs with `docker compose logs --tail 80 db guacamole caddy`. Do not publish logs or configuration with credentials or device identifiers.
- In browser developer tools for your private gateway, the response's CSP should include the exact viewer origin and no wildcard, and a modern iframe from another site should be blocked. A working Guacamole connection normally upgrades to WSS; Guacamole can use its HTTP tunnel fallback. The advertised policies and any private-network permissions still apply on phones.
- To disable this persistent Serve root, use `tailscale serve --https=443 --set-path=/ off` **only if this is the root you configured**. It does not require resetting unrelated Serve routes. Then run `docker compose stop`. This keeps your PostgreSQL volume and configuration.
- Keep Docker, Tailscale, Windows, and the Guacamole version current. Back up the private DB before upgrades. An existing DB volume does not get reinitialized on restart; deleting or editing bootstrap inputs won't change an existing owner. Change the gateway password in Guacamole. If you lose it, start a new isolated gateway only after intentionally backing up or retiring the old one; don’t remove data volumes as generic troubleshooting.
