import { canvasOverlay } from "./canvas-overlay.mjs";
import { AUTO_OPEN_MODES, MODULE_ID, SETTINGS } from "./constants.mjs";
import { findChainTargets, findSplashTargets } from "./geometry.mjs";
import { CombatEaseHud } from "./hud.mjs";
import { getSetting, registerSettings } from "./settings.mjs";
import { clearUserTargets, setUserTargets, targetNearestEnemy } from "./targeting.mjs";

let hudInstance = null;

function getHud() {
  if (!hudInstance) {
    hudInstance = new CombatEaseHud();
  }
  return hudInstance;
}

function shouldAutoShowHud() {
  const mode = getSetting(SETTINGS.AUTO_OPEN);
  if (mode === AUTO_OPEN_MODES.MANUAL) return false;
  if (mode === AUTO_OPEN_MODES.COMBAT_ONLY) {
    return Boolean(game.combat?.started);
  }
  return true;
}

function refreshHud({ autoOpen = false } = {}) {
  const hud = getHud();
  const activeToken = hud.getActiveToken();

  if (!hud.rendered) {
    if (autoOpen && activeToken && shouldAutoShowHud()) {
      hud.render({ force: true });
    }
    return;
  }

  hud.render();
}

Hooks.once("init", () => {
  registerSettings({
    onSettingsChange: () => refreshHud()
  });

  // Register Keybindings (Foundry v14)
  game.keybindings.register(MODULE_ID, "toggleHud", {
    name: "PF2E_COMBAT_EASE.Keybindings.ToggleHud.Name",
    hint: "PF2E_COMBAT_EASE.Keybindings.ToggleHud.Hint",
    editable: [{ key: "KeyB", modifiers: ["Shift"] }],
    onDown: () => {
      const hud = getHud();
      if (hud.rendered) {
        hud.close();
      } else {
        hud.render({ force: true });
      }
      return true;
    }
  });

  game.keybindings.register(MODULE_ID, "targetNearest", {
    name: "PF2E_COMBAT_EASE.Keybindings.TargetNearest.Name",
    hint: "PF2E_COMBAT_EASE.Keybindings.TargetNearest.Hint",
    editable: [{ key: "KeyT", modifiers: ["Shift"] }],
    onDown: () => {
      const hud = getHud();
      const token = hud.getActiveToken();
      if (!token) return false;
      targetNearestEnemy(token, {
        ignoreDefeated: getSetting(SETTINGS.IGNORE_DEFEATED)
      });
      return true;
    }
  });

  game.keybindings.register(MODULE_ID, "clearTargets", {
    name: "PF2E_COMBAT_EASE.Keybindings.ClearTargets.Name",
    hint: "PF2E_COMBAT_EASE.Keybindings.ClearTargets.Hint",
    editable: [{ key: "KeyX", modifiers: ["Shift"] }],
    onDown: () => {
      clearUserTargets();
      return true;
    }
  });
});

Hooks.once("ready", () => {
  if (game.system.id !== "pf2e") return;

  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = {
      getHud,
      toggleHud: () => {
        const hud = getHud();
        return hud.rendered ? hud.close() : hud.render({ force: true });
      },
      targetNearestEnemy,
      clearUserTargets,
      setUserTargets,
      findSplashTargets,
      findChainTargets,
      renderPreview: (preview, sourceToken) => canvasOverlay.renderPreview(preview, sourceToken),
      clearPreview: () => canvasOverlay.clear()
    };
  }

  refreshHud({ autoOpen: true });
});

// Foundry v13/v14 Record-based Scene Controls
Hooks.on("getSceneControlButtons", (controls) => {
  if (game.system.id !== "pf2e") return;
  if (!controls?.tokens?.tools) return;

  controls.tokens.tools.pf2eCombatEase = {
    name: "pf2eCombatEase",
    title: "PF2E_COMBAT_EASE.HudTitle",
    icon: "fa-solid fa-crosshairs",
    order: Object.keys(controls.tokens.tools).length,
    button: true,
    visible: true,
    onChange: () => {
      const hud = getHud();
      if (hud.rendered) {
        hud.close();
      } else {
        hud.render({ force: true });
      }
    }
  };
});

// Auto-update HUD and overlays on gameplay events
Hooks.on("controlToken", () => refreshHud({ autoOpen: true }));
Hooks.on("targetToken", (user) => {
  if (user?.id === game.user?.id) {
    refreshHud({ autoOpen: false });
  }
});
Hooks.on("combatStart", () => refreshHud({ autoOpen: true }));
Hooks.on("combatTurnChange", () => refreshHud({ autoOpen: true }));
Hooks.on("deleteCombat", () => {
  canvasOverlay.clear();
  refreshHud({ autoOpen: false });
});

Hooks.on("updateCombat", (combat, changed) => {
  if ("turn" in changed || "round" in changed || "started" in changed) {
    refreshHud({ autoOpen: true });
  }
});

// Refresh when items are equipped, drawn, stowed, or updated on active actor
for (const hookName of ["createItem", "updateItem", "deleteItem"]) {
  Hooks.on(hookName, (item) => {
    const activeActor = getHud().getActiveToken()?.actor;
    if (activeActor && item?.parent?.id === activeActor.id) {
      refreshHud({ autoOpen: false });
    }
  });
}

Hooks.on("updateActor", (actor) => {
  const activeActor = getHud().getActiveToken()?.actor;
  if (activeActor && actor?.id === activeActor.id) {
    refreshHud({ autoOpen: false });
  }
});

Hooks.on("canvasTearDown", () => {
  canvasOverlay.destroy();
});
