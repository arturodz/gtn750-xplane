**New in v0.3.1**

- Map: with an older Firefox (before version 112) the GTN map could jump to David, Panama and stay there. It now shows the aircraft's position. If the position is lost for more than 5 seconds, the map says NO GPS POSITION instead of showing another place.
- Connection: one device dropping its connection can no longer cut off every other device until the plugin is reloaded, and idle connections stay open longer.
- 1 engine page: fits the window in Firefox before version 126. The GTN itself still doesn't shrink to fit there; zoom the page out (Ctrl and −).
- Radios: the ADF ON/OFF key now has a fix for the CIS Navajo Chieftain, where it used to fail. It turns that aircraft's own ADF volume knob, which is its power switch: OFF turns the knob down and ON brings back the level you had.

These changes were checked against the test server only, not in X-Plane yet.

**Install**

X-Plane 12.1 or later. Unzip the file for your system and copy the GTN750 folder into X-Plane 12/Resources/plugins/, then follow GTN750/README.txt.

- Windows: GTN750-plugin-windows
- macOS (Apple silicon and Intel): GTN750-plugin-macos
- Linux (x86-64): GTN750-plugin-linux

If you installed v0.2.0 or later, SkunkCrafts Updater can update it. The macOS and Linux builds have not yet been flown in X-Plane.
