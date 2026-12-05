# Panel artwork

Every image the panel shows (Home, Utilities, Nearest and Waypoint Info icons, softkey and
Direct-To glyphs, title icons, Intercom arrows and seats, the Waypoint Info tab frames and the
transponder keypad) is drawn here as SVG and is original work for this project, under the
project's MIT license. Nothing is traced or cropped from Garmin material.

Rebuild the images after changing a drawing:

    python3 art/build.py                      # writes art/sprites.json (run from art/)
    CHROME_PATH=<chromium> NODE_PATH=<node_modules with playwright-core> \
      node art/render.cjs art/sprites.json <out folder> fonts

`render.cjs` draws each sprite in headless Chromium and saves a PNG; convert the PNGs to WebP
(lossless) and replace `home-icons.webp`, `gtn-softkeys.webp`, `dto-icons.webp`,
`wpt-frames.webp`, `xpdr-face.webp`, and the six inlined sprites in `gtn.css`
(Utilities tiles, Find magnifier, Intercom, page titles, waypoint tiles, waypoint titles).
Each sprite keeps the cell size and order the CSS expects.
