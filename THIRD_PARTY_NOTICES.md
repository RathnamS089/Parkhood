# Third-party notices

## Nightshift Astro template (visual style)

The host screens' ticket notches and halftone pattern are adapted from the
Nightshift Astro template.
Its name, logo and copy are not used.

MIT License

Copyright (c) 2026 onepaste

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Fonts

Text uses the device's system font (on Apple devices, San Francisco, which is
never embedded or shipped). Elsewhere it falls back to Inter by Rasmus
Andersson, under the SIL Open Font License 1.1 (https://openfontlicense.org),
served through `next/font/google`.

## Landing page pictures

The landing page shows two of the 3D map views from `frontend/public/demo/places/`
(see "3D map view and neighbourhood pictures" below for their credit, which is also printed in each
picture's corner).

## Map data

The driver app has no interactive map any more. Public parking lots come from
OpenStreetMap: data © OpenStreetMap contributors, available under the Open
Database License (https://www.openstreetmap.org/copyright). The attribution is
shown under every list of lots and on each lot's page.

## Street photos of public lots

Photos of public parking lots come from Mapillary (https://www.mapillary.com)
and are licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).
`backend/scripts/seed-public-lots.mjs` copies up to three per lot, at up to 2048 px
wide, into the `public-lot-photos` Supabase Storage bucket. Each lot's page credits the
photographer, links to the original photo on Mapillary and names the licence;
lists of lots carry the general credit.

Lots Mapillary has no photo of get photos from Wikimedia Commons
(https://commons.wikimedia.org) taken within 200 m, and only under CC0, public
domain, CC BY or CC BY-SA licences. Each one's author, licence and Commons page
are stored with it and shown on the lot's page.

With `--upscale`, photos narrower than 2048 px are enlarged with Real-ESRGAN
(https://github.com/xinntao/Real-ESRGAN, BSD-3-Clause) before they are stored.
That is AI upscaling: it adds detail the original didn't record, and the lot's
page says "AI-upscaled" under such photos. CC BY-SA photos changed this way stay
under CC BY-SA.

## Neighbourhood pictures

The demo pictures in `frontend/public/demo/places/` are renders of the OpenFreeMap
street map (https://openfreemap.org) around each demo listing, using
OpenMapTiles schema data built from OpenStreetMap. Map data © OpenStreetMap
contributors, Open Database License (https://www.openstreetmap.org/copyright);
© OpenMapTiles (https://openmaptiles.org). The credit is shown under the
pictures.

Host mode's listing pin picker (`frontend/components/host/workspace/pin-map.tsx`)
uses MapLibre GL JS (BSD 3-Clause) and the OpenFreeMap street style, with the
same credit on the map. `frontend/scripts/copy-maplibre-worker.mjs` copies the
worker into `frontend/public/vendor/maplibre/` before dev and build.

## Vehicle models

The 3D vehicles in `frontend/public/models/vehicles/` are third-party models under the
Creative Commons Attribution 4.0 International licence
(https://creativecommons.org/licenses/by/4.0/). They show no brand logos or
badges. Changes made for ParkFee: textures embedded and resized to 512 px
(`frontend/scripts/vehicles/pack_models.py`); at run time each model is rotated, scaled
to the driver's vehicle size, and car bodies are repainted to the vehicle's
colour.

- `hatchback.glb`, `compact.glb`, `sedan.glb`, `suv.glb`, `minivan.glb`:
  from "Generic passenger car pack" by Comrade1280,
  https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5
  (the copy in the REZVIVO project, which split the pack into one file per car
  and set the axes and ground origin).
- `scooter.glb` (shown for all two-wheelers): "Indian Scooter 3d model low
  poly" by Shiveloper, https://sketchfab.com/3d-models/indian-scooter-3d-model-low-poly-0162842f5bda4ef3b30972fd634c10bb
  (re-scaled and re-oriented copy, textures re-saved as JPEG).

If any of these models can't load, the app falls back to simple vehicles drawn
in code (`frontend/components/driver/car3d/build.ts`).

## Liquid Glass components

`frontend/components/liquid-glass/` holds files copied verbatim, unchanged, from
[Liquid Glass](https://github.com/bilalgursen/liquid-glass) (commit `476bd84`):
the search field, buttons, button group, badge, card, tabs and the glass engine
they share. Update them by copying the files again, never by editing them.

MIT License

Copyright (c) 2026 Bilal Abdullah Gürşen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Their keyboard, focus and ARIA behaviour comes from UI SDK (`@ui-sdk/core`,
`@ui-sdk/react` 0.1.0-beta.13, Apache License 2.0), installed from npm.

## ParkFee Owner demo parking images

`apps/parkfee-owner/public/parking-{1,2,3,4}.webp` are crops from the generated parking illustration supplied with the ParkFee prototype (`generated_images/exec-74b045d8-9f0b-4484-9faa-9496647a3893.png`). They depict fictional parking spaces and are used as demo imagery.

## Impeccable design skill (Claude Code)

`.claude/skills/impeccable/` and `.claude/agents/impeccable-*.md` are copied
verbatim from Impeccable by Paul Bakaus / Renaissance Geek, Inc.
(https://github.com/pbakaus/impeccable, commit ea6c368, skill version 4.13.1),
under the Apache License 2.0. The full licence text is in
`.claude/skills/impeccable/LICENSE`. These files are development tooling for
AI coding agents and are not part of the app or its build.

## OpenStreetMap data (public parking lots and place search)

Public parking lots shown on the driver map (`backend/content/osm-parking.json`,
filled by `npm run data:osm-parking`, and the live fallback in
`/api/public-parking`) come from OpenStreetMap through the Overpass API.
© OpenStreetMap contributors, available under the Open Database License
(ODbL) 1.0: https://www.openstreetmap.org/copyright. The app credits
OpenStreetMap wherever these lots are listed.

Place and address search without a Google Maps key uses Photon
(https://photon.komoot.io) by komoot, which serves OpenStreetMap data under
the same licence.
