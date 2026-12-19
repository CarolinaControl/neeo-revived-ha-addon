<p align="center"><img src="neeo_revived/logo.png" alt="NEEO Revived" width="250"></p>

<p align="center"><b>Give the NEEO remote a second life as a Home Assistant remote.</b><br>
A Home Assistant add-on that serves the NEEO remote its own screens: rooms, TVs, lights, shades, climate and cameras,<br>
driven live by Home Assistant. No cloud, no NEEO app, stock remote firmware.</p>

<p align="center"><img src="docs/screenshots/hero.png" alt="Rooms, a room, a TV and the lights on the NEEO remote" width="100%"></p>

---

## What it does

The NEEO remote never talked to anything but its Brain. This add-on sits between the two: the remote is pointed at
Home Assistant, and the add-on answers in the Brain's own language, with screens it builds from your Home Assistant
entities. The Brain stays on the network for what only it can do (its radio pairs remotes and wakes them).

- **Rooms.** The remote starts on a list of your rooms. Each room has its own home screen with your activities
  (any script or scene), tiles for its TVs, lights, shades, climate and anything you want to toggle.
- **TVs.** Power, art mode, inputs, an HDMI matrix (OREI) with every source on one screen, and the remote's hard keys
  sent to the TV: Samsung (`KEY_*`) or Android / Google TV (`DPAD_*`). Volume can go to the TV or to a receiver.
- **Lights.** Scenes, an On / Off per light and the remote's own sliders for brightness.
- **Light colour.** Tap a light's name for its own screen: brightness, white from warm to cool (with Warm, Neutral
  and Daylight), and eight colours. Each light shows only what it can do.
- **Shades.** A slider per shade (left open, right closed), Open / Close / Stop, and all at once.
- **Climate.** Current temperature, the setting with − / +, and modes, for any number of thermostats or heaters.
- **Security.** Up to 8 cameras as stills, two a row, from the Rooms list. Tap one for a larger picture that
  refreshes every 5 seconds; OK refreshes it now, the arrows go to the next camera.
- **Live state.** Everything follows Home Assistant: change a light in the app and the remote's slider moves.
- **Several remotes.** Each remote keeps its own place in the screens.
- **Safe to try.** One switch (`mode: relay`) hands the remote straight back to the Brain's own screens.

Built on [danieledge/neeo](https://github.com/danieledge/neeo), a reverse-engineered NEEO brain server, which does
the hard part: the remote's protocol, picture format and firmware limits.

## Screenshots

| Rooms | A room | A TV | Lights |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/rooms.png" width="200"> | <img src="docs/screenshots/room-home.png" width="200"> | <img src="docs/screenshots/tv-frame65.png" width="200"> | <img src="docs/screenshots/lights.png" width="200"> |
| **Shades in a room** | **All shades** | **Living room TV** | **Climate** |
| <img src="docs/screenshots/blinds.png" width="200"> | <img src="docs/screenshots/all-blinds.png" width="200"> | <img src="docs/screenshots/tv-living-room.png" width="200"> | <img src="docs/screenshots/climate.png" width="200"> |

### Light colour

Every light that can change colour has a **>** after its name. Tap it:

| Lights | One light |
|:---:|:---:|
| <img src="docs/screenshots/lights.png" width="240"> | <img src="docs/screenshots/light-colour.png" width="240"> |

The white slider runs across the light's own range (here 2000 K to 6535 K); the colour that is on has a white frame.
A light that only dims gets no **>** and no colour screen.

### Security

The last row on the Rooms list. Each still refreshes about every 20 seconds while the screen is open, one camera at
a time, so the remote's Wi-Fi is never flooded; nothing is fetched while no remote is looking.

| Cameras | One camera |
|:---:|:---:|
| <img src="docs/screenshots/security.png" width="240"> | <img src="docs/screenshots/camera.png" width="240"> |

Pictures are Home Assistant camera snapshots (`camera_proxy`), sent to the remote as small JPEGs: 216 × 150 in the
grid, 448 × 252 for one camera. They are stills, not video: the remote's Wi-Fi is too slow for a live stream.

<sub>Rendered from the add-on's own output with a snapshot of a real house (`dev/check.mjs`). On the remote, text uses
its built-in font and the icons come from its own icon set; the room buttons on the Rooms list are pictures the
add-on draws, exactly as shown. The camera pictures here are drawn stand-ins.</sub>

## Requirements

- **Home Assistant OS or Supervised** (the add-on store).
- **A NEEO Brain** on firmware 0.53.x, on the same network, with a **reserved IP address** in your router.
- **A NEEO remote** paired to that Brain (it updates itself to the Brain's remote firmware, 0.53.8).
- Your devices already in Home Assistant: lights, covers, `media_player` and `remote` entities for the TVs, climate,
  cameras, scripts or scenes for activities. For an OREI HDMI matrix, a service that routes an input to an output
  (by default `pyscript.orei_set_route` with `input_id` and `output_id`).

Tip: try it with a **spare** Brain and remote first, so a working NEEO setup is never touched.

## Install

1. **Add the repository.** In Home Assistant: *Settings → Add-ons → Add-on store → ⋮ → Repositories*, add
   `https://github.com/CarolinaControl/neeo-revived-ha-addon`.
2. **Install NEEO Revived** and set its options:

   | Option | What to put |
   |---|---|
   | `brain_ip` | The Brain's (reserved) IP address |
   | `public_host` | Home Assistant's IP address: where the remote will find the add-on |
   | `mode` | `relay` to start with (everything passes through to the Brain), then `ours` |
   | `ui_options` | Leave empty (advanced switches; `dryrun` logs actions instead of running them) |

3. **Start it.** The log shows `[brain] :3000 -> <brain_ip>:3000` and `[run] fonts: 3 Geist faces`.
4. **Point the remote at the add-on.** Open this address once in a browser, with your own addresses:
   ```
   http://<brain_ip>:3000/projects/home/tr2/overrideBrainHost/<public_host>
   ```
   The Brain answers `WITH_GREAT_POWER_COMES_GREAT_RESPONSIBILITY`.
5. **Pair the remote again.** Turn it off, hold **BACK** while turning it on, choose your Brain, and press the top of
   the Brain for one second when the remote asks. In `relay` mode it shows the Brain's usual screens.
6. **Switch to your screens.** Set `mode` to `ours`, restart the add-on, and reload the remote (hold **MENU**, then
   *Reload*, or turn it off and on). It comes up on **Rooms**.

To undo: set `mode` back to `relay`; to leave the add-on entirely, open the step-4 address with the Brain's own IP
in place of `public_host` and pair the remote again.

## Using the remote

| Key | What it does |
|---|---|
| **HOME** | Back one screen (the same as the ‹ arrow at the top) |
| **HOME** held | The Rooms list, from anywhere |
| **CH+ / CH−** | Next / previous room |
| **MENU** held (Rooms, a room) | The remote's own Settings (Reload is there) |
| **VOL / MUTE** | The room's main TV (or its receiver) |
| **POWER** | The room's main TV on / off; held: the remote's own power-off |
| On a TV screen | Arrows, OK, BACK and MENU go to that TV; POWER turns it off |
| On Climate | Up / down change the first thermostat |
| On a camera | OK refreshes the picture; LEFT / RIGHT previous / next camera |

## Your house

Everything the remote shows comes from one file,
[`neeo_revived/app/src/room-config.js`](neeo_revived/app/src/room-config.js). Fork this repository, describe your
rooms there, and add your fork as the add-on repository. The file in this repository is a complete, working example.

```js
export const ROOMS = [
  {
    key: 'living', name: 'Living Room', icon: 'sofa',
    activities: [{ id: 'script.living_room_watch_tv', name: 'Watch TV' }],
    tvs: [{
      name: 'Living Room TV', media: 'media_player.living_room_tv',
      keys: { style: 'androidtv', remote: 'remote.living_room_streamer' },
      volume: { media: 'media_player.receiver' },
      inputs: [['HDMI 1', 'Google TV'], ['HDMI 2', 'Game']]
    }],
    lights: [{ id: 'light.living_room', name: 'Ceiling' }],
    scenes: [{ id: 'scene.living_room_relax', name: 'Relax' }],
    blinds: [{ id: 'cover.living_room_shade', name: 'Window' }],
    toggles: [{ id: 'fan.living_room', name: 'Fan', icon: 'refresh' }]
  }
];
```

| Room field | |
|---|---|
| `key`, `name`, `icon` | Short id, the name shown, and the room's icon (`bed`, `sofa`, `kitchen`, `home`) |
| `activities` | Big buttons on the room's home: scripts or scenes |
| `tvs` | One screen each; the first is the room's main TV (POWER, VOL) |
| `lights`, `scenes`, `allOff` | Up to 4 lights with sliders, up to 8 scenes, the lights *All lights off* turns off |
| `blinds` | Up to 8 shades; more than 3 get the compact one-row-each layout |
| `toggles` | Extra tiles that toggle one entity |
| `panels` | Extra tiles that open a screen of rows: `switch` (On / Off), `number` (a slider over its range), `light` (On / Off and brightness) |
| `keysTv` | Optional: index of a TV that gets the remote's TV keys (arrows, OK, BACK, MENU, VOL) on every screen of the room |

| TV field | |
|---|---|
| `media` | Its `media_player`: state, source, power |
| `power` | More entities switched on and off with it (a receiver, a streamer) |
| `keys` | `{ style: 'samsung' \| 'androidtv', remote }`: where arrows, OK, BACK, MENU go |
| `volume` | `{ media, step }`: VOL / MUTE to a receiver instead of the TV |
| `muteAll` | Media players for a big Mute All button on the TV screen (e.g. both zones of a receiver) |
| `inputs`, `inputsOn` | `[[source, label], ...]` and the `media_player` that switches them (default `media`) |
| `art`, `artLabel` | A Samsung Frame's art mode switch, and the name on its big button (default `Art`) |
| `matrix` | `{ output, sensor, input }`: the HDMI matrix output feeding it, its sensor, the TV input it is wired to |
| `layout: 'big'` | Inputs and Art as four big buttons, no power button (POWER turns the TV off) |
| `buttons`, `powerOnSteps` | Extra service buttons; what follows a power on (`wait`, `source`, `route`) |

`MATRIX` names the matrix's sources and service, `CLIMATES` lists the thermostats, `SECURITY` the cameras (up to 8,
`{ id, name }`; none: no Security row). After a change, bump `version` in
[`neeo_revived/config.yaml`](neeo_revived/config.yaml), push, and update the add-on in Home Assistant.

**Check before you push:** `node dev/check.mjs <a folder with the app's node_modules>` builds every screen against
`dev/states.json`, checks the remote's rules (plain ASCII text, every element on screen, picture sizes, every screen
reachable), dry-runs every button and key, and writes `dev/preview.html`.

## Troubleshooting

| What you see | Why, and what to do |
|---|---|
| The remote shows the Brain's own screens again | It could not reach the add-on or the add-on could not reach the Brain. Usually the **Brain's IP changed**: reserve it in the router, fix `brain_ip`, restart, pair again (step 5). Also avoid using the remote while the add-on restarts. |
| Pictures blink in and out | The remote holds pictures in fixed slots by size, and big ones run out. Keep pictures at most 448 × 76 (`dev/check.mjs` warns). |
| A screen did not change after an update | The add-on asks each remote to reload when its screens are out of date; that happens the next time the remote wakes. If not, hold **MENU** and *Reload*, or turn the remote off and on. |
| Back on the Brain's screens a few minutes after turning two remotes on | The crash guard counts start-ups from all remotes: two within 2 minutes look like a crash and switch to `relay` for 3 minutes. Turn remotes on a couple of minutes apart. |
| Button does nothing | The add-on log names every action and every Home Assistant call that failed. With `ui_options: dryrun` it logs calls without running them. |

## Status

In use in one house, with one remote, since 18 December 2026. Verified on the remote: the Rooms list, room and TV
screens, activities, TV keys, and the light sliders. Checked locally but not yet confirmed on the remote: light
colour, camera stills, shade sliders, every room's TV keys, and several remotes at once. The room setup is a file in a fork, not
yet a form in Home Assistant.

## Repository

```
neeo_revived/            the add-on (Home Assistant builds the image from here)
  config.yaml            name, version, options
  Dockerfile, run.sh     the image and its start
  app/                   danieledge/neeo at the commit in UPSTREAM_COMMIT, plus:
    src/room.js          the screens, keys and actions (in place of upstream's src/ui.js)
    src/room-config.js   your house
  fonts/                 Geist (SIL OFL) for the pictures
dev/                     check.mjs, the state snapshot, preview.html (not part of the image)
docs/screenshots/        the pictures in this README
```

## Credits

- [danieledge/neeo](https://github.com/danieledge/neeo) (ISC): the brain server, picture renderer and the firmware
  research this is built on.
- [Geist](https://vercel.com/font) by Vercel (SIL Open Font License 1.1, `neeo_revived/fonts/OFL.txt`).
- [Lucide](https://lucide.dev) icons (ISC).

NEEO is a trademark of its owner. This project is not affiliated with or endorsed by NEEO or Control4.
