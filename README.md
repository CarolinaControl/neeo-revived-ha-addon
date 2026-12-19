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

## The house interface (mode `ours`)

In mode `ours` the add-on serves its own screens from `neeo_revived/app/src/room.js` (the upstream living-room
interface, `src/ui.js`, is left in place but not used; the Dockerfile points `brain.js` at `room.js`). The remote
starts on a **Rooms** list: Kevin's Room, Living Room, Kitchen and Front Door, plus Climate. Each room has its own home
(activities and tiles), a screen per TV (power, art mode, inputs, OREI matrix sources, remote keys), Lights (scenes and
levels), Blinds and Climate. They use only the remote's built-in fonts and icons, so stock remote firmware is enough.

Keys: HOME = back one screen, HOME held = the Rooms list, CH+ / CH- = next / previous room, MENU held on Rooms or a room's home = the remote's Settings (Reload).
On a TV screen the arrows, OK, BACK, MENU, VOL and CH go to that TV; elsewhere VOL / MUTE drive the room's main TV and
POWER switches it.

Several remotes can share the add-on: each one (known by its network address, so reserve one per remote in the
router) keeps its own screen, last room and updates. Pair each remote to the same Brain the add-on relays to.

Every room, TV and entity lives in `neeo_revived/app/src/room-config.js`. To change what the remote shows, edit that
file, bump `version` in `config.yaml`, push, and update the add-on in Home Assistant.

`dev/check.mjs` checks the screens locally (firmware rules, sizes, every action dry-run) against the snapshot in
`dev/states.json` and writes `dev/preview.html`: `node dev/check.mjs <dir with node_modules>`.

Switch modes with the add-on's `mode` option: `relay` passes everything through to the Brain (the safe fallback),
`ours` serves the rooms. After a change, restart the add-on; the remote reloads by itself when it is awake, otherwise
hold MENU on Rooms and use Reload, or restart the remote.

## Pointing the remote at the add-on

```
GET http://<brain_ip>:3000/projects/home/tr2/overrideBrainHost/<public_host>
```

then re-pair the remote. To undo, send the same URL with the Brain's own IP and re-pair.

## Credits

The app in `neeo_revived/app/` is from [danieledge/neeo](https://github.com/danieledge/neeo) (ISC licence), at the
commit in `neeo_revived/app/UPSTREAM_COMMIT`. NEEO is a trademark of its owner; this project is not affiliated with it.
