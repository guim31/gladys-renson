// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
// The level and the mode are already Gladys scene actions on the device
// features. What they cannot do: run a level for a while and then give the
// unit back to what it did (the unit's own timer: after a shower, while
// cooking), and reset the filter counter after a filter change.
//
// The triggers (filter_due, co2_high) are fired by the hub (src/hub.js),
// never as a consequence of these actions.
// -----------------------------------------------------------------------------

export const SCENE_ACTION_KEYS = { BOOST: 'boost', RESET_FILTER: 'reset_filter' };

export const SCENE_ACTIONS = {
  async [SCENE_ACTION_KEYS.BOOST](hub, { fields }) {
    const until = await hub.startBoost(fields.device, fields.level, fields.minutes);
    return { until: until.toISOString() };
  },
  async [SCENE_ACTION_KEYS.RESET_FILTER](hub, { fields }) {
    const days = await hub.resetFilter(fields.device);
    return { days };
  },
};
