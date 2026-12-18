// Kevin's Bedroom: every Home Assistant entity the remote uses lives here.
// Mapping taken from the house's NEEO Bridge add-on options (Frame 65 / 43, OREI outputs 5 and 6, blinds, Nest).

export const ROOM = { name: "Kevin's Room" };

// The OREI HDMI matrix: input number -> name (the same list as the NEEO Bridge add-on).
export const MATRIX = {
  service: ['pyscript', 'orei_set_route'], // called with { input_id, output_id }
  sources: { 1: 'Google TV 1', 2: 'Google TV 2', 3: 'Magic Mirror', 4: 'Dashboard', 5: 'Security Cams', 6: 'Wall Plate 1', 7: 'Wall Plate 2', 8: 'Wall Plate 3' }
};

// The two Frames. `inputs`: the TV's own HDMI inputs shown as buttons (source name in HA -> label).
// `matrixInput`: the TV input the matrix output is wired to (picking a matrix source also switches the TV there).
export const TVS = {
  tv65: {
    name: 'Frame 65', media: 'media_player.65_frame_tv', remote: 'remote.65_frame_tv',
    art: 'switch.kevin_bedroom_65_frame_tv_art_mode',
    inputs: [['HDMI 1', 'Matrix'], ['HDMI 2', 'Google'], ['HDMI 4', 'Game']],
    matrixOutput: 5, matrixSensor: 'sensor.orei_output_5', matrixInput: 'HDMI 1'
  },
  tv43: {
    name: 'Frame 43', media: 'media_player.43_frame_tv', remote: 'remote.43_frame_tv',
    art: 'switch.frame_tvs_43_frame_tv_art_mode',
    inputs: [['HDMI 1', 'HDMI 1'], ['HDMI 2', 'HDMI 2']],
    matrixOutput: 6, matrixSensor: 'sensor.orei_output_6', matrixInput: 'HDMI 1'
  }
};
// The TV that the VOL and MUTE keys drive on screens that are not a TV's own.
export const MAIN_TV = 'tv65';

// Home's four big buttons: the room's existing NEEO scripts.
export const ACTIVITIES = [
  { id: 'script.neeo_kevin_room_watch_tv', name: 'Watch TV' },
  { id: 'script.neeo_kevin_room_movie_night', name: 'Movie Night' },
  { id: 'script.neeo_kevin_room_art_mode', name: 'Art Mode' },
  { id: 'script.neeo_kevin_room_goodnight', name: 'Goodnight' }
];

export const LIGHTS = [
  { id: 'light.kevin_bedroom', name: 'Bedroom' },
  { id: 'light.hue_color_lamp_1', name: 'Bedside lamp' },
  { id: 'light.hue_color_downlight_1_8', name: 'Closet' },
  { id: 'light.hue_color_downlight_1_9', name: 'Shower' }
];
export const LIGHT_LEVELS = [0, 25, 50, 100];
// "All off" switches these off (only the ones that are on).
export const ALL_OFF = ['light.kevin_bedroom', 'light.hue_color_lamp_1', 'light.hue_color_downlight_1_8', 'light.hue_color_downlight_1_9', 'light.switch_kevinclosetlight'];

export const SCENES = [
  { id: 'scene.kevin_bedroom_energize', name: 'Energize' },
  { id: 'scene.kevin_bedroom_concentrate', name: 'Focus' },
  { id: 'scene.kevin_bedroom_read', name: 'Read' },
  { id: 'scene.kevin_bedroom_relax', name: 'Relax' },
  { id: 'scene.kevin_bedroom_dimmed', name: 'Dimmed' },
  { id: 'scene.kevin_bedroom_nightlight', name: 'Nightlight' },
  { id: 'scene.kevin_bedroom_chinatown', name: 'Red' }
];

export const BLINDS = [
  { id: 'cover.shade_kevin_room_cover', name: 'Bedroom shade' },
  { id: 'cover.shade_kevin_bathroom', name: 'Bathroom shade' }
];

// The Climate screen, top to bottom. UP / DOWN change the first one's setting, CH+ / CH- the second's.
export const CLIMATES = [
  { id: 'climate.nest_learning_thermostat_4th_gen', name: 'NEST', humidity: 'sensor.nest_learning_thermostat_4th_gen_humidity', step: 1, unit: 'F' },
  { id: 'climate.downstairs_space_heater', name: 'Downstairs Space Heater', step: 1, unit: 'F' }
];

export const PURIFIER = { id: 'fan.kevin_bedroom', name: 'Purifier' };
