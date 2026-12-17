# Bunnyon.top video-path pilot

The Vercel homepage (`/`) is this opt-in pilot. The old `/stream-test.html` link redirects to it. The previous viewer is preserved in Git but is not deployed. This pilot tests an encrypted browser-to-browser video stream before the project enables remote input, unattended access, or automatic pairing. It does not expose Windows Remote Desktop or require an iPad app. It does not capture audio or handle controls.

Use Chrome or Edge on Windows and Safari on the iPad. Open the same preview URL on both devices. Start the Windows share, move the code to your iPad privately, tap Watch, and move its reply back to Windows to finish. Codes contain network connection details; don't post them in chat or issue trackers. Move an animated window or game to judge the decoded FPS; a still desktop can send fewer frames even with a 60 FPS capture target. Press Stop on Windows to stop sharing.

Run once on home Wi-Fi, then with the iPad on a different network. An encrypted direct connection can work without a relay; restrictive networks may need temporary TURN credentials entered on both devices. Do not port-forward RDP or place TURN credentials in this repository. The capture rate is a request, not a guarantee. Test resolution, frame rate, and stability on the real PC and iPad before replacing the production viewer.
