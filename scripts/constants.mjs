export const MODULE_ID = "pf2e-combat-ease";

export const SETTINGS = {
  FILTER_MODE: "filterMode",
  AUTO_OPEN: "autoOpen",
  AUTO_SPLASH_ON_TARGET: "autoSplashOnTarget",
  AUTO_CHAIN_ON_TARGET: "autoChainOnTarget",
  IGNORE_DEFEATED: "ignoreDefeated",
  SHOW_ALLIES_QUICK_TARGET: "showAlliesInQuickTarget",
  SPLASH_RADIUS: "splashRadius",
  CHAIN_HOP_RADIUS: "chainHopRadius",
  HUD_POSITION: "hudPosition"
};

export const FILTER_MODES = {
  HELD_ONLY: "held-only",
  NOT_STOWED: "not-stowed"
};

export const AUTO_OPEN_MODES = {
  COMBAT_ONLY: "combat-only",
  ALWAYS: "always",
  MANUAL: "manual"
};

export const COLORS = {
  PRIMARY_TARGET: 0xff4d4d,
  SPLASH_ZONE: 0xff8c1a,
  SPLASH_HIT_ENEMY: 0xffa62b,
  SPLASH_HIT_ALLY: 0xff2e63,
  CHAIN_ARC: 0x38bdf8,
  CHAIN_ARC_GLOW: 0xbae6fd,
  CHAIN_CANDIDATE: 0x94a3b8,
  CHAIN_HOP_RING: 0x0ea5e9,
  AREA_FILL: 0xa855f7,
  HOVER_RING: 0x22c55e
};

export const CHAIN_SPELL_SLUGS = new Set([
  "chain-lightning",
  "electric-arc",
  "ricochet-shot",
  "chain-of-undying"
]);

export const CHAIN_NAME_PATTERNS = [
  /chain\s+lightning/i,
  /цепн(ая|ой|ые)\s+молни/i,
  /electric\s+arc/i,
  /электрическ(ая|ой)\s+дуг/i,
  /ricochet/i,
  /рикошет/i
];

export const EXPANDED_SPLASH_SLUGS = new Set([
  "expanded-splash",
  "directional-bombs"
]);
