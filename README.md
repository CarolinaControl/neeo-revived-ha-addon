# NEEO Revived: Home Assistant add-on (test)

A Home Assistant add-on that runs [danieledge/neeo](https://github.com/danieledge/neeo), a custom brain server for
a NEEO remote. The remote talks to the add-on, which can relay to a real NEEO Brain or serve its own screens driven by
Home Assistant.

**Status: test.** Built for one spare Brain and one spare remote, kept apart from a working NEEO setup.

## Install

1. In Home Assistant: Settings → Add-ons → Add-on store → ⋮ → Repositories, add
   `https://github.com/CarolinaControl/neeo-revived-ha-addon`.
2. Install **NEEO Revived (test)**, check the options, and start it.

## Options

| Option        | Meaning                                                                   |
|---------------|---------------------------------------------------------------------------|
| `brain_ip`    | IP of the real NEEO Brain the remote is paired with                       |
| `public_host` | IP of the Home Assistant host (where the remote will reach the add-on)    |
| `mode`        | `relay` (pass through to the Brain), `test`, or `ours` (add-on's screens) |
| `ui_options`  | Optional space-separated UI option words passed to the server             |

The add-on uses the host network (TCP 3000, UDP 3201; simulator on 3210 at `/sim/`) and reaches Home Assistant
through the Supervisor, so no token is needed.

## Kevin's Room interface (mode `ours`)

In mode `ours` the add-on serves its own screens for Kevin's Bedroom, from `neeo_revived/app/src/room.js` (the
upstream living-room interface, `src/ui.js`, is left in place but not used; the Dockerfile points `brain.js` at
`room.js`). Six screens: Home (activities, room tiles, status), Frame 65, Frame 43, Lights, Blinds and Climate. They
use only the remote's built-in fonts and icons, so stock remote firmware is enough.

Every entity lives in `neeo_revived/app/src/room-config.js`. To change what the remote shows, edit that file, bump
`version` in `config.yaml`, push, and update the add-on in Home Assistant.

`dev/check.mjs` checks the screens locally (firmware rules, sizes, every action dry-run) against the snapshot in
`dev/states.json` and writes `dev/preview.html`: `node dev/check.mjs <dir with node_modules>`.

Switch modes with the add-on's `mode` option: `relay` passes everything through to the Brain (the safe fallback),
`ours` serves the room. After a change, restart the add-on and use Settings → Reload on the remote (or restart it).

## Pointing the remote at the add-on

```
GET http://<brain_ip>:3000/projects/home/tr2/overrideBrainHost/<public_host>
```

then re-pair the remote. To undo, send the same URL with the Brain's own IP and re-pair.

## Credits

The app in `neeo_revived/app/` is from [danieledge/neeo](https://github.com/danieledge/neeo) (ISC licence), at the
commit in `neeo_revived/app/UPSTREAM_COMMIT`. NEEO is a trademark of its owner; this project is not affiliated with it.
