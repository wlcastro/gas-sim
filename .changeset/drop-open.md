---
"@gas-sim/core": patch
---

Drop the `open` dependency. `gas-sim auth` now opens the browser with the platform's own command (`open` on macOS, `xdg-open` on Linux, `rundll32` on Windows), without a shell. As before, the authorization URL is printed first, and a browser that cannot be opened is ignored.
