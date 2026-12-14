import { AUTO_OPEN_MODES, FILTER_MODES, MODULE_ID, SETTINGS } from "./constants.mjs";

export function registerSettings({ onSettingsChange } = {}) {
  const onChange = () => onSettingsChange?.();

  game.settings.register(MODULE_ID, SETTINGS.FILTER_MODE, {
    name: "PF2E_COMBAT_EASE.Settings.FilterMode.Name",
    hint: "PF2E_COMBAT_EASE.Settings.FilterMode.Hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      [FILTER_MODES.HELD_ONLY]: "PF2E_COMBAT_EASE.Settings.FilterMode.HeldOnly",
      [FILTER_MODES.NOT_STOWED]: "PF2E_COMBAT_EASE.Settings.FilterMode.NotStowed"
    },
    default: FILTER_MODES.HELD_ONLY,
    onChange
  });

  game.settings.register(MODULE_ID, SETTINGS.AUTO_OPEN, {
    name: "PF2E_COMBAT_EASE.Settings.AutoOpen.Name",
    hint: "PF2E_COMBAT_EASE.Settings.AutoOpen.Hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      [AUTO_OPEN_MODES.COMBAT_ONLY]: "PF2E_COMBAT_EASE.Settings.AutoOpen.CombatOnly",
      [AUTO_OPEN_MODES.ALWAYS]: "PF2E_COMBAT_EASE.Settings.AutoOpen.Always",
      [AUTO_OPEN_MODES.MANUAL]: "PF2E_COMBAT_EASE.Settings.AutoOpen.Manual"
    },
    default: AUTO_OPEN_MODES.ALWAYS,
    onChange
  });

  game.settings.register(MODULE_ID, SETTINGS.AUTO_SPLASH_ON_TARGET, {
    name: "PF2E_COMBAT_EASE.Settings.AutoSplashOnTarget.Name",
    hint: "PF2E_COMBAT_EASE.Settings.AutoSplashOnTarget.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange
  });

  game.settings.register(MODULE_ID, SETTINGS.AUTO_CHAIN_ON_TARGET, {
    name: "PF2E_COMBAT_EASE.Settings.AutoChainOnTarget.Name",
    hint: "PF2E_COMBAT_EASE.Settings.AutoChainOnTarget.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange
  });

  game.settings.register(MODULE_ID, SETTINGS.IGNORE_DEFEATED, {
    name: "PF2E_COMBAT_EASE.Settings.IgnoreDefeated.Name",
    hint: "PF2E_COMBAT_EASE.Settings.IgnoreDefeated.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange
  });

  game.settings.register(MODULE_ID, SETTINGS.SHOW_ALLIES_QUICK_TARGET, {
    name: "PF2E_COMBAT_EASE.Settings.ShowAlliesInQuickTarget.Name",
    hint: "PF2E_COMBAT_EASE.Settings.ShowAlliesInQuickTarget.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: false,
    onChange
  });

  game.settings.register(MODULE_ID, SETTINGS.SPLASH_RADIUS, {
    name: "PF2E_COMBAT_EASE.Settings.SplashRadius.Name",
    hint: "PF2E_COMBAT_EASE.Settings.SplashRadius.Hint",
    scope: "world",
    config: true,
    type: Number,
    range: { min: 5, max: 30, step: 5 },
    default: 5,
    onChange
  });

  game.settings.register(MODULE_ID, SETTINGS.CHAIN_HOP_RADIUS, {
    name: "PF2E_COMBAT_EASE.Settings.ChainHopRadius.Name",
    hint: "PF2E_COMBAT_EASE.Settings.ChainHopRadius.Hint",
    scope: "world",
    config: true,
    type: Number,
    range: { min: 10, max: 60, step: 5 },
    default: 30,
    onChange
  });

  game.settings.register(MODULE_ID, SETTINGS.HUD_POSITION, {
    scope: "client",
    config: false,
    type: Object,
    default: {}
  });
}

export function getSetting(key) {
  return game.settings.get(MODULE_ID, key);
}

export async function setSetting(key, value) {
  return game.settings.set(MODULE_ID, key, value);
}
