# Windows keyboard and mouse helper

Use only on your own PC. No admin access, network ports, Mac app, or Windows service is needed.
1. Start the Windows helper and open the loopback URL printed in its window in Chrome or Edge. On the PC, keep one monitor active and select **Entire screen** when sharing.
2. On the Mac, open Bunnyon.top and enter the pairing PIN. Approve the viewer on the PC, then click **Enable mouse and keyboard** in the Windows helper page.
3. On the viewing browser, click the stream to enter browser fullscreen. Mouse and keyboard go to Windows only while fullscreen and approved. Press Escape to exit and release. On Windows, click Disable, use Pause/Break, or stop sharing to end input.

The helper accepts input only on loopback from its local page, requires separate local approval, does not start with Windows, and stops injecting input when the local heartbeat expires. Mac key positions are translated to the Windows layout. This is basic desktop input; games with raw input or elevated windows may ignore it. Avoid typing passwords while sharing.

The helper embeds the Windows sharing page. Merging or refreshing Vercel updates the viewer, not an existing executable. Rebuild and release the signed helper from the updated source for Windows-side changes such as the 1080p/60 FPS target.

For a Windows amd64 build from a POSIX shell with Go installed: `sh windows-helper/build.sh`. For Windows ARM64: `GOARCH=arm64 sh windows-helper/build.sh`.
