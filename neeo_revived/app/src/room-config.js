// The house as the remote sees it: every Home Assistant entity the screens use lives here.
// TVs, matrix outputs and blinds follow the house's NEEO Bridge add-on options.
//
// A room:
//   key, name, icon (a glyph name of room.js SYMBOL)
//   activities: big buttons on the room's home: { name, id, on } (script / scene / switch turned on; on: [entity, state]
//     lights the button, otherwise it is lit while the entity is on)
//   tvs: see TV below. The first one is the room's main TV: POWER switches it, VOL / MUTE drive it.
//   lights: { id, name } (up to 6; 5 fit beside 6 scenes); id may be a list: several lights as one row,
//     or a fan (fan.*): On / Off and a speed slider, scenes: { id, name } (at most 8), allOff: lights "All lights off" switches off;
//   scenesAllOff: false drops the All off button beside the scenes on the Lights screen
//   fans: { id, name } (at most 2): ceiling fans on the room's Climate screen, On / Off and a speed slider
//   keysTv: index of a TV that gets the remote's TV keys on every screen of the room (optional)
//   blinds: { id, name } (at most 8), toggles: extra tiles that toggle one entity { id, name, icon }, or press a button
//     { name, icon, press, state } (a garage door opener: the tile shows `state` and is lit while it is open)
//   climate: false - no Climate tile
//   panels: extra tiles that open a screen of rows { name, icon, state (lights the tile), rows, note }; a row is
//     { name, switch } (On / Off), { name, number } (a slider over the number's range) or { name, light, onData } (On / Off
//     and a brightness slider, or a fan's speed; onData goes with turn_on), { name, fan, presets: true } (On / Off and
//     the fan's preset modes as buttons, for a fan without speeds), { name, stats: [{ label, id }] } (read-only values,
//     three a row) or { name, status } (read only: see STATUS below); at most 6 rows
//     active: [[entity, [states]]] - the tile is lit while any entity is in one of its states (in place of state);
//     activeText: added to the tile's name while lit (default 'on')
//
// A status row (an appliance or a printer, read only):
//   state: its state sensor (Running, Paused, Finished...), detail: what it is doing now (Rinse, Spin, Printing...),
//   active: the states that count as busy, pct: progress %, left: time left (min or h), task: what it works on,
//   facts: [{ label, id } | { label, id, of }] (a value; `of` makes it "id / of"), alerts: [{ id, label, not }] (shown
//   while id is on, or while it is not `not`)
//
// A TV:
//   name, media (its media_player: state, source, power), power: extra entities switched on and off with it
//   offAlso: entities only switched off with it. POWER turns everything off when any of media and power is on
//   keys: { style: 'samsung' | 'androidtv', remote } - where the arrow, OK, BACK, MENU and CH keys go (none: no keys)
//         or 'matrix': they follow the matrix source on the TV's output (MATRIX.keys)
//   keysMatrix: true - keep keys, but while the TV is on matrix.input the arrows, OK, BACK and MENU follow the
//         matrix source (MATRIX.keys; none listed: they do nothing); VOL and MUTE stay on the TV
//   volume: { media, step } - VOL / MUTE go to this media_player (a receiver); without it they go to the keys' remote
//   muteAll: media_players for a big Mute All button on the TV screen (and no Mute beside Home / Back)
//   inputs: [[source, label]] buttons that select a source on `inputsOn` (default: media)
//   layout: 'big' = the inputs and Art as four big buttons, no power or remote-key buttons (POWER key turns it off)
//   art: Frame art mode switch; artLabel: its big button's name (default 'Art')
//   topRow: 'inputs' puts the inputs, Art Mode and Off on one line at the top (no Turn on / Turn off button)
//   slowWake: true for a TV on Wi-Fi: an input button waits for the TV to be reported on before switching
//   matrix: { output, sensor, input } - OREI output feeding the TV, its source picker (its input_id attribute is read), the TV input it is wired to
//          self: { source: input } - a source reached by picking that input (on inputsOn or the TV) instead of routing
//          the matrix (e.g. the source the receiver itself feeds into the matrix: routing it would loop);
//          hide: [source numbers] left off this TV's list
//   buttons: extra buttons on the TV screen: { label, service: 'domain.service', id }
//   modes: [{ name, id, hide, number }] - buttons that open a list of a select entity's options (sound mode, picture
//         mode); hide: options left off the list; number: { id, name } a slider under the list (e.g. the backlight)
//   powerOnSteps: what follows a power on, in order: { wait: ms } | { source: name } | { route: matrix input }

export const MATRIX = {
  service: ['orei_hdmi_matrix', 'set_route'], // the OREI HDMI Matrix integration; called with { input_id, output_id }
  sources: { 1: 'Google TV 1', 2: 'Google TV 2', 3: 'Magic Mirror', 4: 'Dashboard', 5: 'Security Cams', 6: 'Wall Plate 1', 7: 'Wall Plate 2', 8: 'Wall Plate 3' },
  // for a TV with keys: 'matrix' or keysMatrix: where the remote's keys go while the TV shows each source
  // (none listed: volume only)
  keys: {
    1: { style: 'androidtv', remote: 'remote.living_room_google_stream' }, // Google TV 1: the Living Room Google TV
    2: { style: 'androidtv', remote: 'remote.google_tv_streamer' }, // Google TV 2: the Kitchen Google TV
    3: { press: { up: 'button.magicmirror_restart', ok: 'button.magicmirror_restart' }, label: 'restart Magic Mirror' },
    4: { press: { ok: 'button.server_closet_homepage_kiosk_reload_page' }, label: 'reload the Dashboard' }
  }
};

// The Security screen (last on the Rooms list): camera stills, two a row, up to 8. A camera opens on its own with a
// larger picture. Pictures come from Home Assistant's camera snapshots (camera_proxy).
// POWER held opens a menu (room.js zpower): every room's All Off / Goodnight activity, then these (at most 6): a script,
// scene, switch or button, { id, name }; the remote's own "Turn off the remote" is always last.
export const POWER_MENU = [];

// Apps > Tesla (Dec 27): one car (Teslemetry). Unlock, the frunk, the tonneau, the charge port and the vents take a
// second press within 6 s.
export const TESLA = { name: 'CyberTruck', ids: {
  battery: 'sensor.battery_level_2', charging: 'sensor.charging_2', power: 'sensor.charger_power_2', full: 'sensor.time_to_full_charge_2',
  added: 'sensor.charge_energy_added_2', volts: 'sensor.charger_voltage_2', amps: 'sensor.charger_current_2', cable: 'binary_sensor.charge_cable_2',
  limit: 'number.charge_limit_2', current: 'number.charge_current_2', charge: 'switch.charge_2',
  lock: 'lock.lock_2', climate: 'climate.climate_2', inside: 'sensor.inside_temperature_2', outside: 'sensor.outside_temperature_2',
  sentry: 'switch.sentry_mode_2', defrost: 'switch.defrost_2', frunk: 'cover.frunk_2', tonneau: 'cover.garage_cybertruck_tonneau',
  port: 'cover.charge_port_door_2', vents: 'cover.windows_2', flash: 'button.flash_lights_2', honk: 'button.honk_horn_2', online: 'binary_sensor.teslemetry_status_2',
  home: 'binary_sensor.cybertruck_located_at_home',
  seatL: 'select.seat_heater_front_left_2', seatR: 'select.seat_heater_front_right_2', wheel: 'select.steering_wheel_heater_2',
  coolL: 'select.garage_cybertruck_seat_cooler_front_left', coolR: 'select.garage_cybertruck_seat_cooler_front_right',
  doors: ['binary_sensor.front_driver_door_2', 'binary_sensor.front_passenger_door_2', 'binary_sensor.rear_driver_door_2', 'binary_sensor.rear_passenger_door_2'],
  windows: ['binary_sensor.front_driver_window_2', 'binary_sensor.front_passenger_window_2', 'binary_sensor.rear_driver_window_2', 'binary_sensor.rear_passenger_window_2']
} };

// Apps > Sensors (Dec 27): the tablet dashboard's Sensors view (tablet-view/sensors), in four groups. kind: temp (a
// temperature sensor, or a climate's current temperature), humidity, air (air quality: a place's pm25, co2, co, voc
// and word sensors, graded Good / Moderate / Poor by the worst), door (on = open), occupancy, leak (on = wet).
// Occupancy is by area: each line is a place with every motion / presence sensor in it (ids); the place is occupied
// while any of them is on. room = the remote's room it belongs to (ROOMS key), for when rooms show it themselves.
// To add a sensor: put its id in the place's ids, or add a place.
export const SENSORS = { name: 'Sensors', groups: [
  { key: 'temps', name: 'Temperatures', kind: 'temp', items: [
    { id: 'sensor.living_room_presence_multi_sensor_fp300_temperature', name: 'Living Room' },
    { id: 'sensor.up_air_quality_temperature', name: 'Upstairs' },
    { id: 'sensor.up_air_quality_temperature_2', name: 'Downstairs' },
    { id: 'sensor.door_sensor_front_door_temperature_2', name: 'Front Door' },
    { id: 'sensor.door_sensor_back_door_temperature', name: 'Back Door' },
    { id: 'sensor.door_sensor_roof_stairs_temperature', name: 'Roof Stairs' },
    { id: 'sensor.universal_electronics_inc_urc4460bc0_x_r_temperature', name: 'Laundry Room' },
    { id: 'sensor.door_sensor_kevin_room_temp', name: "Kevin's Room" },
    { id: 'sensor.universal_electronics_inc_urc4460bc0_x_r_temperature_2', name: "Kevin's Bathroom" }] },
  { key: 'humidity', name: 'Humidity', kind: 'humidity', items: [
    { id: 'sensor.living_room_presence_multi_sensor_fp300_humidity', name: 'Living Room' },
    { id: 'sensor.kitchen_presence_multi_sensor_kitchen_humidity', name: 'Kitchen' },
    { id: 'sensor.temp_sensor_kevin_shower_humidity', name: "Kevin's Bathroom" },
    { id: 'sensor.up_air_quality_humidity', name: 'Upstairs' },
    { id: 'sensor.up_air_quality_humidity_2', name: 'Downstairs' }] }, // Dec 28: the server closets moved to SERVERS
  { key: 'air', name: 'Air Quality', kind: 'air', items: [
    { name: 'Upstairs', pm25: 'sensor.up_air_quality_pm2_5', co2: 'sensor.up_air_quality_carbon_dioxide', voc: 'sensor.up_air_quality_voc_index' },
    { name: 'Downstairs', pm25: 'sensor.up_air_quality_pm2_5_2', co2: 'sensor.up_air_quality_carbon_dioxide_2', voc: 'sensor.up_air_quality_voc_index_2' },
    { name: 'Rooftop Stairs', pm25: 'sensor.first_air_quality_monitor_pm2_5', co: 'sensor.first_air_quality_monitor_carbon_monoxide', voc: 'sensor.first_air_quality_monitor_volatile_organic_compounds_index' },
    { name: 'Living Room Purifier', pm25: 'sensor.kevin_bedroom_samsung_air_purifier_a_vtww_tp2_21_common_fine_dust' },
    { name: "Kevin's Room Purifier", pm25: 'sensor.kevin_bedroom_purifier_pm2_5', word: 'sensor.kevin_bedroom_purifier_air_quality' },
    { name: 'Upstairs Purifier', pm25: 'sensor.upstairs_air_purifier_pm2_5', word: 'sensor.upstairs_air_purifier_air_quality' }] },
  { key: 'doors', name: 'Doors', kind: 'door', items: [
    { id: 'binary_sensor.ratgdo1_dry_contact_open', name: 'Garage' },
    { id: 'binary_sensor.door_sensor_front_door', name: 'Front Door' },
    { id: 'binary_sensor.door_sensor_back_door_ias_zone', name: 'Back Door' },
    { id: 'binary_sensor.door_sensor_roof_stairs_ias_zone', name: 'Roof Stairs' },
    { id: 'binary_sensor.door_sensor_laundry', name: 'Laundry Room' },
    { id: 'binary_sensor.door_sensor_kevin_room_ias', name: "Kevin's Room" },
    { id: 'binary_sensor.universal_electronics_inc_urc4460bc0_x_r_iaszone', name: "Kevin's Bathroom" }] },
  { key: 'occupancy', name: 'Occupancy', kind: 'occupancy', items: [
    { name: 'Living Room', room: 'living', ids: ['binary_sensor.living_room_presence_multi_sensor_fp300_occupancy'] },
    { name: 'Kitchen', room: 'kitchen', ids: ['binary_sensor.kitchen_presence_multi_sensor_kitchen_occupancy'] }, // Dec 28: Aqara FP300 (Matter)
    { name: "Kevin's Room", room: 'kevin', ids: ['binary_sensor.switch_kevinclosetlight_motion_detection', 'binary_sensor.in_wall_motion_dimmer_500s_motion_detection'] },
    { name: 'Half Bath', ids: ['binary_sensor.switch_half_bath_fan_motion_detection'] },
    { name: 'Driveway', ids: ['binary_sensor.hue_outdoor_motion_sensor_1_motion'] }] },
  { key: 'leaks', name: 'Leaks', kind: 'leak', items: [
    { id: 'binary_sensor.leak_sensor_downstairs_bathroom_iaszone', name: 'Downstairs Bathroom' },
    { id: 'binary_sensor.leak_sensor_kitchen_iaszone', name: 'Kitchen' },
    { id: 'binary_sensor.leak_sensor_laundry_iaszone', name: 'Laundry' },
    { id: 'binary_sensor.leak_sensor_kitchen_sink_iaszone', name: 'Kitchen Sink' },
    { id: 'binary_sensor.leak_sensor_kevin_toilet_iaszone', name: "Kevin's Toilet" },
    { id: 'binary_sensor.leak_sensor_kevin_sink_iaszone', name: "Kevin's Sink" }] }
] };

// Dec 28: Apps > Servers. One screen per machine (rows: a stat each; kind pct shows a bar, warn / bad at 80 / 90 % unless
// given), and the server closets (temperature, humidity, battery; warm / hot at 85 / 95 F, damp above 60 %).
// Row kinds: pct, temp (F), num, since (an uptime / last boot timestamp), rate (kB/s), dur (seconds), drives (status
// sensors 'normal' or problem binary sensors 'off' are fine; temps: their temperatures), text. The Dream Machine and
// UNAS wait for HA's UniFi Network integration (Kevin, Dec 28).
export const SERVERS = { name: 'Servers', hosts: [
  { key: 'ha', name: 'Home Assistant', icon: 'home', rows: [
    { name: 'CPU', kind: 'pct', id: 'sensor.system_monitor_processor_use' },
    { name: 'Memory', kind: 'pct', id: 'sensor.system_monitor_memory_usage' },
    { name: 'Disk', kind: 'pct', id: 'sensor.system_monitor_disk_usage', size: 'sensor.system_monitor_disk_use', free: 'sensor.system_monitor_disk_free' },
    { name: 'CPU temperature', kind: 'temp', id: 'sensor.system_monitor_processor_temperature', warn: 158, bad: 176 },
    { name: 'Load (5 min)', kind: 'num', id: 'sensor.system_monitor_load_5_min' },
    { name: 'Up', kind: 'since', id: 'sensor.system_monitor_last_boot' }] },
  { key: 'nas', name: 'Synology', sub: 'Xserve, DS1821+', icon: 'nas', rows: [
    { name: 'CPU', kind: 'pct', id: 'sensor.xserve_cpu_utilization_total' },
    { name: 'Memory', kind: 'pct', id: 'sensor.xserve_memory_usage_real' },
    { name: 'Volume 1', kind: 'pct', id: 'sensor.xserve_volume_1_volume_used', size: 'sensor.xserve_volume_1_used_space', status: 'sensor.xserve_volume_1_status' },
    { name: 'Temperature', kind: 'temp', id: 'sensor.xserve_temperature', warn: 150, bad: 165 },
    { name: 'Network', kind: 'rate', id: 'sensor.xserve_network_down', up: 'sensor.xserve_network_up' },
    { name: 'Drives', kind: 'drives', ids: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `sensor.xserve_drive_${n}_status`), temps: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `sensor.xserve_drive_${n}_temperature`) },
    { name: 'Cache SSDs', kind: 'drives', ids: ['sensor.xserve_cache_device_1_status', 'sensor.xserve_cache_device_2_status'], temps: ['sensor.xserve_cache_device_1_temperature', 'sensor.xserve_cache_device_2_temperature'] }] },
  { key: 'nvr', name: 'UniFi NVR', sub: 'UNVR', icon: 'cctv', rows: [
    { name: 'CPU', kind: 'pct', id: 'sensor.network_video_recorder_cpu_utilization' },
    { name: 'Memory', kind: 'pct', id: 'sensor.network_video_recorder_memory_utilization' },
    { name: 'Temperature', kind: 'temp', id: 'sensor.network_video_recorder_cpu_temperature', warn: 176, bad: 194 },
    { name: 'Storage', kind: 'pct', id: 'sensor.network_video_recorder_storage_utilization', warn: 101, bad: 101 }, // a recorder runs full by design
    { name: 'Recording', kind: 'dur', id: 'sensor.network_video_recorder_recording_capacity' },
    { name: 'Drives', kind: 'drives', ids: [1, 2, 3, 4].map((n) => `binary_sensor.network_video_recorder_hdd_${n}`) },
    { name: 'Up', kind: 'since', id: 'sensor.network_video_recorder_uptime' }] }
], closets: [
  { name: 'Downstairs', temp: 'sensor.temp_sensor_downstairs_server_rack_temperature', humidity: 'sensor.temp_sensor_downstairs_server_rack_humidity', battery: 'sensor.temp_sensor_downstairs_server_rack_battery' },
  { name: 'Attic', temp: 'sensor.temp_sensor_attic_server_rack_temperature', humidity: 'sensor.temp_sensor_attic_server_rack_humidity', battery: 'sensor.temp_sensor_attic_server_rack_battery' },
  { name: 'Garage', temp: 'sensor.temp_sensor_garage_server_rack_temperature', humidity: 'sensor.temp_sensor_garage_server_rack_humidity', battery: 'sensor.temp_sensor_garage_server_rack_battery' },
  { name: 'Homepage kiosk', temp: 'sensor.server_closet_homepage_kiosk_cpu_temperature', note: 'CPU', warn: 150, bad: 170 }
] };

// Each remote's own room (by its reserved address): its name on top of the Rooms screen, beside the weather.
// A remote not listed shows the weather alone.
export const REMOTE_ROOM = { '10.0.1.103': 'kevin', '10.0.1.104': 'living', '10.0.1.105': 'kitchen', '10.0.1.106': 'rooftop', '10.0.1.107': 'garage' };
// What that line calls the remote (else "<its room> Remote"). Kept short: the weather shares the line.
export const REMOTE_LABEL = { '10.0.1.103': "Kevin's Remote" };

export const SECURITY = {
  name: 'Security',
  cameras: [
    { id: 'camera.doorbell_lite_high_resolution_channel', name: 'Front Door' },
    { id: 'camera.back_of_house', name: 'Back of House' },
    { id: 'camera.10_0_1_97', name: 'Rooftop 1' },
    { id: 'camera.stairs_camera', name: 'Stairs' },
    { id: 'camera.backyard_2', name: 'Backyard' },
    { id: 'camera.10_0_1_98', name: 'Rooftop 2' },
    { id: 'camera.driveway_camera', name: 'Driveway' },
    { id: 'camera.mailbox_2', name: 'Mailbox' }
  ]
};

// The Climate screen, top to bottom (reached from every room). UP / DOWN change the first, CH+ / CH- the second.
export const CLIMATES = [
  { id: 'climate.nest_learning_thermostat_4th_gen', name: 'NEST', humidity: 'sensor.nest_learning_thermostat_4th_gen_humidity', step: 1, unit: 'F' },
  { id: 'climate.space_heater_heater', name: 'Downstairs Space Heater', step: 1, unit: 'F' }
];

const SHADES = {
  kevin: { id: 'cover.shade_kevin_room_cover', name: 'Kevin bedroom' },
  kevinBath: { id: 'cover.shade_kevin_bathroom', name: 'Kevin bathroom' },
  topStairs: { id: 'cover.shade_top_stairs_cover', name: 'Top of stairs' },
  bathroom: { id: 'cover.shade_bathroom_cover', name: 'Bathroom' },
  driveway: { id: 'cover.shade_driveway_cover', name: 'Driveway' },
  frontDoor: { id: 'cover.shade_front_door_cover', name: 'Front door' },
  dining: { id: 'cover.shade_dining_room_cover', name: 'Dining room' },
  kitchen: { id: 'cover.shade_kitchen_cover', name: 'Kitchen' }
};

// air purifiers: VeSync Core400S (sensor.<k>_air_quality, _pm2_5, _filter_lifetime) and the Samsung one (localthings)
const vesyncStats = (k) => ({
  name: 'Air', stats: [
    { label: 'Air quality', id: `sensor.${k}_air_quality` },
    { label: 'PM2.5', id: `sensor.${k}_pm2_5` },
    { label: 'Filter life', id: `sensor.${k}_filter_lifetime` }
  ]
});
const SAMSUNG_AIR = 'kevin_bedroom_samsung_air_purifier_a_vtww_tp2_21_common'; // in the living room, whatever its name says
const samsungStats = {
  name: 'Air', stats: [
    { label: 'PM10', id: `sensor.${SAMSUNG_AIR}_dust` },
    { label: 'PM2.5', id: `sensor.${SAMSUNG_AIR}_fine_dust` },
    { label: 'PM1.0', id: `sensor.${SAMSUNG_AIR}_super_fine_dust` },
    { label: 'Odor', id: `sensor.${SAMSUNG_AIR}_odor` },
    { label: 'Filter used', id: `sensor.${SAMSUNG_AIR}_hepa_filter_usage` },
    { label: 'Filter', id: `sensor.${SAMSUNG_AIR}_filter_status` }
  ]
};

// the laundry machines and the 3D printers (status rows on the Upstairs room's panels)
const WASHER = 'laundry_room_samsung_washer_da_wm_tp2_20_common', DRYER = 'laundry_room_samsung_dryer_da_wm_tp2_20_common';
const RUN = ['run', 'pause'], PRINTING = ['running', 'pause', 'prepare', 'slicing'];
const laundry = (name, k, alerts) => ({
  name,
  status: {
    state: `sensor.${k}_machine_state`, detail: `sensor.${k}_progress`, active: RUN,
    pct: `sensor.${k}_progress_percent`, left: `sensor.${k}_completion_time`,
    alerts: [...alerts, { id: `sensor.${k}_alarm_code`, label: 'Alarm', not: 'none' }]
  }
});
const printer = (name, s) => ({
  name,
  status: {
    state: `sensor.p1s_${s}_print_status`, detail: `sensor.p1s_${s}_current_stage`, active: PRINTING,
    pct: `sensor.p1s_${s}_print_progress`, left: `sensor.p1s_${s}_remaining_time`, task: `sensor.p1s_${s}_task_name`,
    facts: [
      { label: 'Nozzle', id: `sensor.p1s_${s}_nozzle_temperature` },
      { label: 'Bed', id: `sensor.p1s_${s}_bed_temperature` },
      { label: 'Layer', id: `sensor.p1s_${s}_current_layer`, of: `sensor.p1s_${s}_total_layer_count` }
    ],
    alerts: [{ id: `binary_sensor.p1s_${s}_print_error`, label: 'Print error' }, { id: `binary_sensor.p1s_${s}_hms_errors`, label: 'Printer warning' }]
  }
});

// a WLED, fully controllable (Dec 22, Rooftop): on / off and brightness, effect and palette (< >), speed and intensity,
// colour (the room's light screen `light`), presets (a list screen) and audio reactive
const wled = (name, k, light, audio) => ({
  name, icon: 'wled', state: `light.${k}`,
  rows: [
    { name, light: `light.${k}` },
    { name: 'Effect', cycle: `light.${k}` },
    { name: 'Palette', cycle: `select.${k}_color_palette` },
    { name: 'Speed', number: `number.${k}_speed`, compact: true },
    { name: 'Intensity', number: `number.${k}_intensity`, compact: true },
    { links: [{ label: 'Colour', light }, { label: 'Presets', options: `select.${k}_preset` }, { label: 'Audio', toggle: audio }] }
  ]
});

// Dec 27: the Denon's zone 2 (the kitchen's speakers) as its own screen, opened from a mode screen's Zone 2 row:
// On / Off, mute, volume, its source, and sound modes. rename: how a source shows; sounds: the modes offered (up to 12).
// Dec 27: the zone amp (Monoprice 6-zone, ids media_player.zone_11-16): each speaker area is two zones, with a group
// volume (number.<area>_speakers_volume) and mute switch from HA. A panel each: its tile opens On / Off, Mute, Volume,
// source and the two zones. sources: names for the amp's Source 1-6 (unnamed: "Source N").
const AMP_SOURCES = {};
const speakers = (name, area, zones) => ({
  name, icon: 'speaker', activeText: '', active: zones.map((z) => [z, ['on']]),
  speakers: { zones, volume: `number.${area}_speakers_volume`, mute: `switch.${area}_speakers_mute`, sources: AMP_SOURCES, step: 3 }
});

const ZONE2 = {
  rename: { Source: 'Same as Zone 1', 'Living Room TV': 'Google TV', Videocore: 'Matrix', 'TV Audio': 'XLR Input', 'HEOS Music': 'HEOS' },
  hide: [],
  sounds: ['AUTO', 'STEREO', 'ALL ZONE STEREO', 'MCH STEREO', 'MUSIC', 'MOVIE', 'GAME', 'DIRECT', 'PURE DIRECT', 'DOLBY DIGITAL', 'DTS SURROUND', 'VIRTUAL'],
  step: 0.02
};

export const ROOMS = [
  {
    key: 'living', name: 'Living Room', icon: 'sofa',
    keysTv: 0, // every Living Room screen: arrows, OK, BACK, MENU go to Google TV 1, or on the matrix input to the matrix source (HOME: back a screen)
    chVolume: { media: 'media_player.living_room_denon_avr_s970h_2', step: 0.02 }, // CH + / - on the Living Room TV, Sound mode and Picture mode screens: zone 2's volume (elsewhere CH changes room)
    activities: [
      { id: 'script.neeo_living_room_watch_tv', name: 'Watch TV' },
      { id: 'script.neeo_living_room_movie_night', name: 'Movie Night' },
      { id: 'script.neeo_living_room_goodnight', name: 'All Off' }
    ],
    tvs: [
      {
        // Dec 22, Kevin's layout ('av'); the Denon through the Denon & Marantz AVR integration since Dec 23: the Samsung (On, Off, HDMI 1), the Denon's inputs (Google TV 1 on CBL/SAT, the
        // matrix's output 1 on Media Player, TV Audio = the XLR input), Sound mode (the Denon's zone 1, Zone 2 on / off)
        // and Picture mode (the Samsung's, with its backlight), then the matrix sources.
        // VOL / MUTE: zone 1 on every Living Room screen; CH + / - on this TV's screens: zone 2's volume (chVolume)
        name: 'Living Room TV', media: 'media_player.85_qled_tv', layout: 'av',
        tvLabel: '85 Samsung QLED', tvInput: ['External device with AVR-S970H', 'HDMI 1'], // the Denon's eARC port
        avrLabel: 'Denon AVR',
        power: ['media_player.living_room_denon_avr_s970h', 'media_player.living_room_google_stream'],
        // Dec 30 (Kevin): the Samsung's own turn_on is unreliable; the Google TV's wakes it over HDMI-CEC every time
        wakeBy: ['media_player.living_room_google_stream'],
        keys: { style: 'androidtv', remote: 'remote.living_room_google_stream' }, keysMatrix: true, // on Media Player: the matrix source's keys
        volume: { media: 'media_player.living_room_denon_avr_s970h' },
        muteAll: ['media_player.living_room_denon_avr_s970h', 'media_player.living_room_denon_avr_s970h_2'], // zones 1 and 2
        muteKey: 'all', // the remote's MUTE, on every Living Room screen: mute / unmute both zones (the Zone 1 button mutes zone 1 alone)
        inputsOn: 'media_player.living_room_denon_avr_s970h',
        inputs: [['Living Room TV', 'Google TV'], ['Videocore', 'Matrix'], ['TV Audio', 'XLR Input']], // the Denon's Media Player input, renamed Videocore (Dec 22); TV Audio = the XLR input
        // the Denon's second HDMI out feeds matrix input 1 (Google TV 1): routing 1 to output 1 would loop, so the
        // Google TV 1 button picks the Denon's own Google TV input instead (`self`)
        // Dec 30 (Kevin): every source, Google TV 1 and Wall Plate 3 too; Google TV 1 only picks the Denon's Google TV input
        matrix: { output: 1, sensor: 'select.orei_hdmi_matrix_output_1', input: 'Videocore', self: { 1: 'Living Room TV' } },
        // Dec 30: the Samsung and the Denon each on a screen of its own, where the remote's arrows, OK, BACK and MENU
        // work that device (the Denon's through its on-screen menu); VOL stays on zone 1
        modesOrder: [1, 0], // Picture mode, then Sound mode (Kevin, Dec 30)
        buttons: [{ label: 'Zone 2', service: 'media_player.toggle', id: 'media_player.living_room_denon_avr_s970h_2' }], // at the bottom beside Zone 1, lit while on
        subs: [
          // sources: every input the device lists (Kevin, Dec 30), renamed; Picture mode stays on the TV screen
          { key: 'samsung', name: 'Samsung', label: '85 Samsung QLED', media: 'media_player.85_qled_tv',
            sources: { rename: { 'External device with AVR-S970H': 'Denon (HDMI 1)', 'Amazon Alexa': 'Alexa', 'Peacock TV': 'Peacock' } },
            keys: { style: 'samsung', remote: 'remote.85_qled_tv' } },
          { key: 'denon', name: 'Denon', label: 'Denon AVR', media: 'media_player.living_room_denon_avr_s970h',
            sources: { rename: { 'Living Room TV': 'Google TV', Videocore: 'Matrix', 'TV Audio': 'XLR Input', 'HEOS Music': 'HEOS' }, hide: ['Source'] },
            keys: { style: 'denon', media: 'media_player.living_room_denon_avr_s970h' },
            commands: [{ label: 'Setup menu', cmd: 'MNMEN ON' }, { label: 'Option', cmd: 'MNOPT' }, { label: 'Info', cmd: 'MNINF' }] }
        ],
        modes: [
          {
            // Dec 23: the Denon & Marantz AVR integration. The category (Movie / Music / Game / Pure) first, then the
            // modes the receiver offers for it and this input, the sub's level, and zone 2
            name: 'Sound mode', sound: 'media_player.living_room_denon_avr_s970h', category: 'select.living_room_denon_avr_s970h_sound_category',
            number: { id: 'number.living_room_denon_avr_s970h_subwoofer_volume', name: 'Sub' },
            zone1: true, // Dec 30: Zone 1 (its volume; Mute) above Zone 2, both off the TV screen
            toggle: { name: 'Zone 2', id: 'media_player.living_room_denon_avr_s970h_2', zone: ZONE2 } // On / Off under the list; its name opens Zone 2
          },
          {
            name: 'Picture mode', id: 'select.living_room_85_samsung_qled_picture_mode',
            number: { id: 'number.living_room_85_samsung_qled_backlight', name: 'Backlight' }
          }
        ]
      }
    ],
    lights: [
      { id: 'light.living_room', name: 'Living room' },
      { id: 'light.dining_room', name: 'Dining room' },
      { id: 'light.foyer_light_2', name: 'Foyer' },
      { id: 'light.hue_color_downlight_1_2', name: 'Stairs' },
      { id: ['light.kitchen', 'light.kitchen_counter', 'light.cabinent'], name: 'Kitchen' } // cans, island, cabinets
    ],
    allOff: ['light.living_room', 'light.dining_room', 'light.foyer_light_2', 'light.hue_color_downlight_1_2', 'light.kitchen', 'light.kitchen_counter', 'light.cabinent'],
    // the three at the top of the tablet's Main Floor dashboard; Lights Off stands in for the All off button
    scenes: [
      { id: 'scene.downstairs_bright_2', name: 'Lights Bright' },
      { id: 'scene.downstairs_mood', name: 'Mood Lights' },
      { id: 'scene.downstairs_lights_off', name: 'Lights Off' }
    ],
    scenesAllOff: false,
    blinds: [SHADES.driveway, SHADES.frontDoor, SHADES.dining, SHADES.kitchen],
    fans: [{ id: 'fan.living_room_ceiling_fan', name: 'Ceiling fan' }], // on the Climate screen
    panels: [
      {
        name: 'Ambilight', icon: 'lamp', state: 'switch.tv_ambilight',
        rows: [
          { name: 'Ambilight', switch: 'switch.tv_ambilight' },
          { name: 'Ambilight brightness', number: 'number.tv_ambilight_brightness' },
          { name: 'Warm white', light: 'light.wled', onData: { effect: 'Solid', rgbw_color: [0, 0, 0, 255] } } // WLED's white channel
        ],
        note: 'Warm white shows when Ambilight is off'
      },
      {
        name: 'Air purifier', icon: 'purifier', state: `fan.${SAMSUNG_AIR}`,
        rows: [{ name: 'Samsung purifier', fan: `fan.${SAMSUNG_AIR}`, presets: true }, samsungStats] // modes, no speeds
      }
    ]
  },
  {
    key: 'kitchen', name: 'Kitchen', icon: 'kitchen',
    activities: [
      // the scripts route a matrix input to outputs 2 and 8; each is lit while output 2 shows it (`on`)
      { id: 'script.kitchen_hdmi_matrix_2', name: 'Google TV 2', on: ['select.orei_hdmi_matrix_output_2', 2] },
      { id: 'script.kitchen_security_cameras', name: 'Security Cams', on: ['select.orei_hdmi_matrix_output_2', 5] }, // input 5 (it was 4, the Dashboard, until Dec 22)
      { id: 'script.kitchen_magic_mirror', name: 'Magic Mirror', on: ['select.orei_hdmi_matrix_output_2', 3] },
      { id: 'switch.frame_tvs_32_frame_tv_art_mode', name: 'Art Mode' } // turns Art Mode on
    ],
    tvs: [
      {
        // Dec 22: laid out like the Frame 65. The TV's own keys, but on HDMI 1 (the matrix) the arrows and OK follow
        // the matrix source (Google TV 2, Dashboard reload, Magic Mirror); VOL / MUTE always the Denon's Zone 2
        name: 'Kitchen TV', media: 'media_player.32_frame_tv', keys: { style: 'samsung', remote: 'remote.kitchen_frame_tv' }, keysMatrix: true,
        layout: 'big', art: 'switch.frame_tvs_32_frame_tv_art_mode', artLabel: 'Art Mode', slowWake: true, // on Wi-Fi
        volume: { media: 'media_player.living_room_denon_avr_s970h_2', step: 0.02 },
        buttons: [{ label: 'Zone 2', service: 'media_player.toggle', id: 'media_player.living_room_denon_avr_s970h_2' }], // lit while on
        inputs: [['HDMI 1', 'Matrix'], ['HDMI 2', 'HDMI 2']],
        matrix: { output: 2, sensor: 'select.orei_hdmi_matrix_output_2', input: 'HDMI 1' },
        powerOnSteps: [{ wait: 4000 }, { source: 'HDMI 1' }, { route: 1 }],
        modes: [
          { name: 'Sound output', id: 'select.frame_tvs_32_frame_tv_speaker_select', // no soundbar: TV speakers or optical to the Denon
            toggle: { name: 'Zone 2', id: 'media_player.living_room_denon_avr_s970h_2', zone: ZONE2 } }, // the Denon's zone 2 plays in the kitchen
          {
            name: 'Picture mode', id: 'select.frame_tvs_32_frame_tv_picture_mode', hide: ['eco', 'entertainment'],
            number: { id: 'number.frame_tvs_32_frame_tv_backlight', name: 'Backlight' }
          }
        ]
      }
    ],
    lights: [
      { id: 'light.kitchen', name: 'Kitchen' },
      { id: 'light.cabinent', name: 'Cabinets' },
      { id: 'light.kitchen_counter', name: 'Island' },
      { id: 'light.dining_room', name: 'Dining room' }
    ],
    allOff: ['light.kitchen', 'light.cabinent', 'light.kitchen_counter', 'light.dining_room'],
    scenes: [
      { id: 'scene.kitchen_bright', name: 'Bright' },
      { id: 'scene.kitchen_concentrate', name: 'Focus' },
      { id: 'scene.kitchen_read', name: 'Read' },
      { id: 'scene.kitchen_relax', name: 'Relax' },
      { id: 'scene.kitchen_dimmed', name: 'Dimmed' },
      { id: 'scene.kitchen_nightlight', name: 'Nightlight' }
    ],
    blinds: [SHADES.kitchen]
  },
  {
    key: 'front', name: 'Front Door', icon: 'home',
    activities: [],
    tvs: [
      {
        // Dec 22: laid out like the Frame 65: Power, HDMI 1 / HDMI 2, Picture (backlight and colour temperature), the
        // matrix (on HDMI 3: a matrix source switches the display to it). A signage display: no sound or picture modes
        name: 'Samsung 50', media: 'media_player.samsung50_display', layout: 'big', powerButton: true,
        keys: 'matrix', // the keys follow what output 3 shows (MATRIX.keys); volume is always the Samsung
        volume: { media: 'media_player.samsung50_display', step: 0.02 }, // VOL / MUTE: the Samsung itself, whatever the matrix plays
        inputs: [['HDMI 1', 'HDMI 1'], ['HDMI 2', 'HDMI 2']],
        matrix: { output: 3, sensor: 'select.orei_hdmi_matrix_output_3', input: 'HDMI 3' },
        modesLabel: 'Picture',
        modes: [{
          name: 'Backlight and colour',
          numbers: [
            { id: 'number.samsung50_display_backlight', name: 'Backlight', presets: [0, 25, 50, 75, 100] }, // 0: its minimum, 1
            { id: 'number.samsung50_display_color_temperature', name: 'Colour temperature' }
          ]
        }]
      }
    ],
    lights: [
      { id: 'light.foyer', name: 'Foyer' },
      { id: 'light.foyer_light_2', name: 'Foyer light' }
    ],
    allOff: ['light.foyer', 'light.foyer_light_2'],
    scenes: [],
    // every shade in the house
    blinds: Object.values(SHADES)
  },
  {
    key: 'upstairs', name: 'Upstairs', icon: 'stairs',
    activities: [],
    lights: [
      { id: 'light.switch_upstairs_light', name: 'Upstairs light' },
      { id: 'light.switch_laundry_room', name: 'Laundry room' },
      { id: 'light.switch_rooftop_stairs', name: 'Rooftop stairs' },
      { id: 'light.attic', name: 'Attic' }
    ],
    allOff: ['light.switch_upstairs_light', 'light.switch_laundry_room', 'light.switch_rooftop_stairs', 'light.attic'],
    scenes: [],
    blinds: [SHADES.topStairs],
    panels: [
      {
        name: 'Air purifier', icon: 'purifier', state: 'fan.upstairs_air_purifier',
        rows: [{ name: 'Upstairs purifier', light: 'fan.upstairs_air_purifier' }, vesyncStats('upstairs_air_purifier')]
      },
      {
        name: 'Laundry', icon: 'laundry', activeText: 'running',
        active: [[`sensor.${WASHER}_machine_state`, RUN], [`sensor.${DRYER}_machine_state`, RUN]],
        rows: [
          laundry('Washer', WASHER, [{ id: `binary_sensor.${WASHER}_detergent_low`, label: 'Detergent low' }, { id: `binary_sensor.${WASHER}_softener_low`, label: 'Softener low' }]),
          laundry('Dryer', DRYER, [])
        ]
      },
      {
        name: '3D printers', icon: 'printer', activeText: 'printing',
        active: [['sensor.p1s_01p09c4b3001080_print_status', PRINTING], ['sensor.p1s_01p00c531900353_print_status', PRINTING]],
        rows: [printer('P1S 1080', '01p09c4b3001080'), printer('P1S 0353', '01p00c531900353')]
      }
    ]
  },
  {
    key: 'kevin', name: "Kevin's Room", icon: 'bed',
    keysTv: 0, // every Kevin's Room screen: arrows, OK, BACK, MENU, VOL, MUTE go to the Frame 65
    // the new remote's own scripts (the NEEO Bridge remotes keep script.neeo_kevin_room_*)
    activities: [
      { id: 'script.revived_kevin_watch_tv', name: 'Watch TV' }, // 65 on HDMI 2 (Google), lights Relax
      { id: 'script.revived_kevin_security_cams', name: 'Security Cams' }, // matrix 5 -> output 5, 65 on HDMI 1
      { id: 'script.revived_kevin_art_mode', name: 'Art Mode' }, // 65 and 43 Art Mode, lights Relax
      { id: 'script.revived_kevin_goodnight', name: 'Goodnight' } // both Frames off, both shades closed, lights off
    ],
    tvs: [
      {
        name: 'Frame 65', media: 'media_player.65_frame_tv', keys: { style: 'samsung', remote: 'remote.65_frame_tv' }, keysMatrix: true,
        layout: 'big', art: 'switch.kevin_bedroom_65_frame_tv_art_mode', artLabel: 'Art Mode',
        inputs: [['HDMI 1', 'Matrix'], ['HDMI 2', 'Google TV'], ['HDMI 4', 'Game Console']],
        matrix: { output: 5, sensor: 'select.orei_hdmi_matrix_output_5', input: 'HDMI 1' },
        modes: [ // buttons on its screen, each opening a list of the TV's own options
          { name: 'Sound mode', id: 'select.kevin_bedroom_65_frame_tv_sound_mode_ip_control', hide: ['standard', 'amplify'] },
          {
            name: 'Picture mode', id: 'select.kevin_bedroom_65_frame_tv_picture_mode', hide: ['eco', 'entertainment'],
            number: { id: 'number.kevin_bedroom_65_frame_tv_backlight', name: 'Backlight' } // a slider under the modes
          }
        ]
      },
      {
        name: 'Frame 43', media: 'media_player.43_frame_tv', keys: { style: 'samsung', remote: 'remote.43_frame_tv' }, keysMatrix: true,
        layout: 'big', art: 'switch.frame_tvs_43_frame_tv_art_mode', slowWake: true, // on Wi-Fi
        inputs: [['HDMI 1', 'HDMI 1'], ['HDMI 2', 'HDMI 2']],
        matrix: { output: 6, sensor: 'select.orei_hdmi_matrix_output_6', input: 'HDMI 1' }
      }
    ],
    lights: [
      { id: 'light.kevin_bedroom', name: 'Bedroom' },
      { id: 'light.hue_color_lamp_1', name: 'Bedside lamp' },
      { id: 'light.hue_color_downlight_1_8', name: 'Closet' }, // Dec 30 (Kevin): the closet's Hue can, dimmed here; its wall switch stays on
      { id: 'light.kevin_bathroom', name: 'Kevin Bathroom' } // the Kevin Bathroom group: shower and bathroom lights
    ],
    allOff: ['light.kevin_bedroom', 'light.hue_color_lamp_1', 'light.hue_color_downlight_1_8', 'light.kevin_bathroom'], // not the closet's wall switch: it powers the Hue can
    scenes: [
      { id: 'scene.kevin_bedroom_energize', name: 'Energize' },
      { id: 'scene.kevin_bedroom_concentrate', name: 'Focus' },
      { id: 'scene.kevin_bedroom_read', name: 'Read' },
      { id: 'scene.kevin_bedroom_relax', name: 'Relax' },
      { id: 'scene.kevin_bedroom_dimmed', name: 'Dimmed' },
      { id: 'scene.kevin_bedroom_nightlight', name: 'Nightlight' },
      { id: 'scene.kevin_bedroom_chinatown', name: 'Red' }
    ],
    blinds: [SHADES.kevin, SHADES.kevinBath, SHADES.topStairs],
    fans: [{ id: 'fan.kevin_ceiling_fan', name: 'Ceiling fan' }], // on the Climate screen
    panels: [
      {
        name: 'Air purifier', icon: 'purifier', state: 'fan.kevin_bedroom',
        rows: [{ name: 'Kevin purifier', light: 'fan.kevin_bedroom' }, vesyncStats('kevin_bedroom_purifier')] // On / Off, speed, the air
      }
    ]
  },
  {
    // Dec 22: the roof. The TV and its Google TV are not set up yet (placeholder screen; matrix output 7 works);
    // Dec 27: Speakers is the zone amp's zones 5 and 6
    key: 'rooftop', name: 'Rooftop', icon: 'sun',
    activities: [],
    tvs: [
      {
        name: 'Rooftop TV', media: 'media_player.rooftop_tv', layout: 'big', powerButton: true, // not set up yet
        inputs: [['HDMI 1', 'HDMI 1'], ['HDMI 2', 'Google TV']],
        matrix: { output: 7, sensor: 'select.orei_hdmi_matrix_output_7', input: 'HDMI 1' }
      }
    ],
    // the WLEDs as lights: their colour screens (Colour >); no Lights tile, the WLED tiles are the way in
    lights: [
      { id: 'light.rooftop_wled_rooftop', name: 'WLED inside' },
      { id: 'light.rooftop_wled_rooftop_outside', name: 'WLED outside' }
    ],
    lightsTile: false,
    climateLast: true, // tiles: TV, Speakers, WLED inside, WLED outside, Climate (the AC: its air handler is on the roof)
    allOff: ['light.rooftop_wled_rooftop', 'light.rooftop_wled_rooftop_outside'],
    scenes: [],
    panels: [
      speakers('Speakers', 'rooftop', ['media_player.zone_15', 'media_player.zone_16']), // the zone amp's zones 5 and 6
      wled('WLED inside', 'rooftop_wled_rooftop', 0, 'switch.rooftop_wled_rooftop_inside_audio_reactive'),
      wled('WLED outside', 'rooftop_wled_rooftop_outside', 1, 'switch.rooftop_wled_rooftop_outside_audio_reactive')
    ]
  },
  {
    // Dec 22: the garage door (RATGDO: a button that opens / closes it, the door's state on the tile) and the outside
    // and stair lights (on / off switches)
    key: 'garage', name: 'Garage', icon: 'garage',
    activities: [],
    toggles: [{ name: 'Garage door', icon: 'warehouse', press: 'button.ratgdo1_toggle_door', state: 'cover.ratgdo1_door' }],
    climate: false,
    panels: [
      {
        name: 'Lights', icon: 'bulb',
        active: [['switch.scene_controller_front_door', ['on']], ['switch.scene_controller_backyard', ['on']], ['switch.outlet_under_stairs_light', ['on']], ['light.ratgdo1_light', ['on']]],
        rows: [
          { name: 'Front door', switch: 'switch.scene_controller_front_door' },
          { name: 'Backyard', switch: 'switch.scene_controller_backyard' },
          { name: 'Under stairs', switch: 'switch.outlet_under_stairs_light' },
          { name: 'Garage door light', switch: 'light.ratgdo1_light' }
        ]
      },
      speakers('Backyard speakers', 'backyard', ['media_player.zone_11', 'media_player.zone_12']), // the zone amp's zones 1 and 2
      speakers('Garage speakers', 'garage', ['media_player.zone_13', 'media_player.zone_14']) // zones 3 and 4
    ],
    allOff: ['switch.scene_controller_front_door', 'switch.scene_controller_backyard', 'switch.outlet_under_stairs_light', 'light.ratgdo1_light']
  }
];
