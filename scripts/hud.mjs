import { canvasOverlay } from "./canvas-overlay.mjs";
import {
  getCombatSpells,
  getCombatStrikes,
  getNearbyTargetList
} from "./combat-data.mjs";
import { FILTER_MODES, MODULE_ID, SETTINGS } from "./constants.mjs";
import {
  findAreaTargets,
  findChainTargets,
  findSplashTargets,
  getTokenRelation,
  tokenDistanceFeet
} from "./geometry.mjs";
import { getSetting, setSetting } from "./settings.mjs";
import {
  clearUserTargets,
  highlightTokenOnCanvas,
  setUserTargets,
  targetNearestEnemy,
  toggleTokenTarget
} from "./targeting.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

function escapeHtml(str) {
  if (foundry?.utils?.escapeHTML) return foundry.utils.escapeHTML(String(str ?? ""));
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class CombatEaseHud extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "pf2e-combat-ease-hud",
    classes: ["pf2e-combat-ease"],
    tag: "section",
    window: {
      title: "PF2E_COMBAT_EASE.HudTitle",
      icon: "fa-solid fa-crosshairs",
      frame: true,
      positioned: true,
      resizable: true,
      minimizable: true
    },
    position: {
      width: 390,
      height: "auto"
    },
    actions: {
      toggleFilterMode: CombatEaseHud.#onToggleFilterMode,
      targetNearest: CombatEaseHud.#onTargetNearest,
      clearTargets: CombatEaseHud.#onClearTargets,
      toggleTarget: CombatEaseHud.#onToggleTarget,
      rollStrike: CombatEaseHud.#onRollStrike,
      drawItem: CombatEaseHud.#onDrawItem,
      castSpell: CombatEaseHud.#onCastSpell,
      pinPreview: CombatEaseHud.#onPinPreview,
      targetPreviewAll: CombatEaseHud.#onTargetPreviewAll,
      targetPreviewEnemies: CombatEaseHud.#onTargetPreviewEnemies
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/combat-hud.hbs`
    }
  };

  #pinnedSpec = null; // { kind: "strike"|"spell"|"quick-splash"|"quick-chain", id?: string }
  #hoverSpec = null;
  #lastState = {
    sourceToken: null,
    strikes: [],
    spells: [],
    activePreview: null
  };
  #savePosTimeout = null;
  #abortController = null;

  /**
   * Resolve the active token: controlled token first, else owned current combatant token.
   */
  getActiveToken() {
    const controlled = canvas?.tokens?.controlled?.[0] ?? null;
    if (controlled?.actor) return controlled;

    if (game.combat?.started) {
      const combatantToken = game.combat.combatant?.token?.object ?? null;
      if (combatantToken?.actor && (game.user.isGM || combatantToken.actor.isOwner)) {
        return combatantToken;
      }
    }
    return null;
  }

  _initializeApplicationOptions(options) {
    const initialized = super._initializeApplicationOptions(options);
    try {
      const saved = getSetting(SETTINGS.HUD_POSITION);
      if (saved && typeof saved.left === "number" && typeof saved.top === "number") {
        const maxLeft = Math.max(20, (window?.innerWidth ?? 1280) - 180);
        const maxTop = Math.max(20, (window?.innerHeight ?? 720) - 120);
        initialized.position.left = Math.min(Math.max(10, saved.left), maxLeft);
        initialized.position.top = Math.min(Math.max(10, saved.top), maxTop);
      } else {
        initialized.position.left = 110;
        initialized.position.top = 80;
      }
    } catch {
      // Settings may not be registered yet
    }
    return initialized;
  }

  _onPosition(position) {
    super._onPosition?.(position);
    if (typeof position?.left !== "number" || typeof position?.top !== "number") return;
    clearTimeout(this.#savePosTimeout);
    this.#savePosTimeout = setTimeout(() => {
      setSetting(SETTINGS.HUD_POSITION, {
        left: Math.round(position.left),
        top: Math.round(position.top)
      }).catch(() => {});
    }, 250);
  }

  async _prepareContext() {
    const sourceToken = this.getActiveToken();
    const actor = sourceToken?.actor ?? null;

    if (!actor) {
      this.#lastState = { sourceToken: null, strikes: [], spells: [], activePreview: null };
      canvasOverlay.clear();
      return {
        hasActor: false
      };
    }

    const filterMode = getSetting(SETTINGS.FILTER_MODE);
    const ignoreDefeated = getSetting(SETTINGS.IGNORE_DEFEATED);
    const showAllies = getSetting(SETTINGS.SHOW_ALLIES_QUICK_TARGET);
    const baseSplashRadius = Number(getSetting(SETTINGS.SPLASH_RADIUS)) || 5;
    const chainHopRadius = Number(getSetting(SETTINGS.CHAIN_HOP_RADIUS)) || 30;

    const { strikes, stowedFilteredCount } = getCombatStrikes(actor, {
      filterMode,
      baseSplashRadius
    });

    const spells = getCombatSpells(actor, { chainHopFeet: chainHopRadius });

    const targetsRaw = Array.from(game.user?.targets ?? []).filter((t) => t?.scene === canvas?.scene);
    const targetedIds = new Set(targetsRaw.map((t) => t.id));

    const targets = targetsRaw.map((t) => {
      const d = tokenDistanceFeet(sourceToken, t);
      return {
        id: t.id,
        name: t.name,
        img: t.document?.texture?.src ?? t.actor?.img ?? "icons/svg/mystery-man.svg",
        relation: getTokenRelation(sourceToken, t),
        distanceFormatted: Number.isFinite(d) ? `${d} ${game.i18n.localize("PF2E_COMBAT_EASE.UI.FeetShort")}` : ""
      };
    });

    const allSceneTokens = canvas?.tokens?.placeables ?? [];
    const nearbyTargets = getNearbyTargetList(sourceToken, allSceneTokens, {
      ignoreDefeated,
      showAllies,
      targetedIds
    }).map((nt) => ({
      ...nt,
      hasDistance: nt.distance != null
    }));

    // Mark strikes/spells with pinned state & primary variant flag
    const pinned = this.#pinnedSpec;
    const formattedStrikes = strikes.map((s) => ({
      ...s,
      isPinned: pinned?.kind === "strike" && pinned?.id === s.id,
      variants: s.variants.map((v) => ({
        ...v,
        isPrimaryVariant: v.index === 0
      }))
    }));

    const formattedSpells = spells.map((sp) => ({
      ...sp,
      hasPreview: sp.isChain || sp.isArea,
      isPinned: pinned?.kind === "spell" && pinned?.id === sp.id
    }));

    this.#lastState = {
      sourceToken,
      strikes: formattedStrikes,
      spells: formattedSpells,
      activePreview: null
    };

    const activePreview = this.#computePreview(this.#hoverSpec ?? this.#pinnedSpec, {
      autoIfEmpty: true
    });
    this.#lastState.activePreview = activePreview;
    canvasOverlay.renderPreview(activePreview, sourceToken);

    const filterModeLabel =
      filterMode === FILTER_MODES.HELD_ONLY
        ? game.i18n.localize("PF2E_COMBAT_EASE.UI.ModeHeldOnly")
        : game.i18n.localize("PF2E_COMBAT_EASE.UI.ModeNotStowed");

    return {
      hasActor: true,
      actor: {
        name: sourceToken.name || actor.name,
        img: actor.img ?? sourceToken.document?.texture?.src ?? "icons/svg/mystery-man.svg"
      },
      filterModeLabel,
      stowedFilteredCount,
      targets,
      strikes: formattedStrikes,
      spells: formattedSpells,
      nearbyTargets,
      splashRadius: baseSplashRadius,
      chainHopRadius,
      isQuickSplashPinned: pinned?.kind === "quick-splash",
      isQuickChainPinned: pinned?.kind === "quick-chain",
      previewHtml: this.#buildPreviewHtml(activePreview)
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.#abortController?.abort();
    this.#abortController = new AbortController();
    const { signal } = this.#abortController;
    const el = this.element;
    if (!el) return;

    // Hovering a splash strike or chain/AoE spell updates preview without full re-render
    for (const row of el.querySelectorAll("[data-hover-preview]")) {
      row.addEventListener(
        "pointerenter",
        () => {
          const raw = row.dataset.hoverPreview ?? "";
          const [kind, id] = raw.split(":");
          this.#setHoverSpec({ kind, id });
        },
        { signal }
      );
      row.addEventListener(
        "pointerleave",
        () => {
          this.#setHoverSpec(null);
        },
        { signal }
      );
    }

    // Hovering a target chip or quick-target highlights that token on the canvas
    for (const chip of el.querySelectorAll("[data-hover-token-id]")) {
      chip.addEventListener(
        "pointerenter",
        () => {
          const token = canvas?.tokens?.get(chip.dataset.hoverTokenId);
          highlightTokenOnCanvas(token, true);
        },
        { signal }
      );
      chip.addEventListener(
        "pointerleave",
        () => {
          const token = canvas?.tokens?.get(chip.dataset.hoverTokenId);
          highlightTokenOnCanvas(token, false);
        },
        { signal }
      );
    }
  }

  _onClose(options) {
    this.#abortController?.abort();
    this.#abortController = null;
    this.#hoverSpec = null;
    canvasOverlay.clear();
    return super._onClose?.(options);
  }

  #setHoverSpec(spec) {
    this.#hoverSpec = spec;
    const preview = this.#computePreview(this.#hoverSpec ?? this.#pinnedSpec, {
      autoIfEmpty: true
    });
    this.#lastState.activePreview = preview;
    canvasOverlay.renderPreview(preview, this.#lastState.sourceToken);

    const slot = this.element?.querySelector(".pce-preview-slot");
    if (slot) {
      slot.innerHTML = this.#buildPreviewHtml(preview);
    }
  }

  /**
   * Compute preview data (Splash / Chain / Area) from an explicit spec or automatic target rules.
   */
  #computePreview(spec, { autoIfEmpty = false } = {}) {
    const sourceToken = this.#lastState.sourceToken ?? this.getActiveToken();
    if (!sourceToken || !canvas?.tokens) return null;

    const allTokens = canvas.tokens.placeables ?? [];
    const targets = Array.from(game.user?.targets ?? []).filter((t) => t?.scene === canvas?.scene);
    const ignoreDefeated = getSetting(SETTINGS.IGNORE_DEFEATED);
    const baseSplashRadius = Number(getSetting(SETTINGS.SPLASH_RADIUS)) || 5;
    const chainHopRadius = Number(getSetting(SETTINGS.CHAIN_HOP_RADIUS)) || 30;

    // Resolve explicit spec (pinned or hovered)
    if (spec) {
      if (spec.kind === "quick-splash") {
        const primaries = targets.length > 0 ? targets : this.#fallbackPrimaryTarget(sourceToken);
        if (primaries.length === 0) return null;
        return findSplashTargets(primaries, allTokens, baseSplashRadius, {
          sourceToken,
          ignoreDefeated
        });
      }

      if (spec.kind === "quick-chain") {
        return findChainTargets(targets[0] ?? null, allTokens, chainHopRadius, {
          sourceToken,
          ignoreDefeated
        });
      }

      if (spec.kind === "strike") {
        const strike = this.#lastState.strikes.find((s) => s.id === spec.id);
        if (strike?.isSplash) {
          const primaries = targets.length > 0 ? targets : this.#fallbackPrimaryTarget(sourceToken);
          if (primaries.length === 0) return null;
          return findSplashTargets(primaries, allTokens, strike.splashRadius || baseSplashRadius, {
            sourceToken,
            ignoreDefeated
          });
        }
      }

      if (spec.kind === "spell") {
        const spell = this.#lastState.spells.find((sp) => sp.id === spec.id);
        if (spell?.isChain) {
          if (spell.chainMode === "arc") {
            // Electric Arc: up to 2 enemies within 30 ft of caster
            return findChainTargets(targets[0] ?? null, allTokens, 30, {
              sourceToken,
              ignoreDefeated,
              maxTargets: 2,
              initialRangeFeet: 30
            });
          }
          return findChainTargets(targets[0] ?? null, allTokens, spell.chainHopFeet || chainHopRadius, {
            sourceToken,
            ignoreDefeated
          });
        }
        if (spell?.isArea) {
          const center =
            spell.areaShape === "emanation"
              ? sourceToken
              : targets[0] ?? this.#fallbackPrimaryTarget(sourceToken)[0] ?? null;
          if (!center) return null;
          return findAreaTargets(center, allTokens, spell.areaRadius, {
            sourceToken,
            shape: spell.areaShape,
            ignoreDefeated,
            includeCenter: spell.areaShape !== "emanation"
          });
        }
      }
    }

    // Automatic preview when targets are selected
    if (autoIfEmpty && targets.length > 0) {
      if (getSetting(SETTINGS.AUTO_SPLASH_ON_TARGET)) {
        const readySplash = this.#lastState.strikes.find((s) => s.isSplash && !s.needsDraw);
        if (readySplash) {
          return findSplashTargets(targets, allTokens, readySplash.splashRadius || baseSplashRadius, {
            sourceToken,
            ignoreDefeated
          });
        }
      }
    }

    return null;
  }

  #fallbackPrimaryTarget(sourceToken) {
    const allTokens = canvas?.tokens?.placeables ?? [];
    const ignoreDefeated = getSetting(SETTINGS.IGNORE_DEFEATED);
    const nearby = getNearbyTargetList(sourceToken, allTokens, {
      ignoreDefeated,
      showAllies: false
    });
    const firstEnemy = nearby.find((n) => n.isEnemy)?.tokenRef;
    return firstEnemy ? [firstEnemy] : [];
  }

  #buildPreviewHtml(preview) {
    if (!preview) return "";

    if (preview.mode === "splash") {
      const title = game.i18n.format("PF2E_COMBAT_EASE.UI.PreviewTitleSplash", {
        radius: preview.radiusFeet
      });
      const allyCount = preview.allies.length;
      const pills = preview.allAffected
        .map((item) => {
          const cls = [
            "pce-preview-pill",
            item.isPrimary ? "is-primary" : "",
            item.relation === "ally" ? "is-ally" : ""
          ]
            .filter(Boolean)
            .join(" ");
          const tag = item.isPrimary
            ? game.i18n.localize("PF2E_COMBAT_EASE.UI.SplashPrimary")
            : `${item.distance} ${game.i18n.localize("PF2E_COMBAT_EASE.UI.FeetShort")}`;
          return `<span class="${cls}">${escapeHtml(item.token.name)} <small>(${escapeHtml(tag)})</small></span>`;
        })
        .join("");

      const emptyMsg =
        preview.splashHits.length === 0
          ? `<div class="pce-muted">${escapeHtml(game.i18n.localize("PF2E_COMBAT_EASE.UI.PreviewEmpty"))}</div>`
          : "";

      const warning =
        allyCount > 0
          ? `<div class="pce-preview-warning"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(
              game.i18n.format("PF2E_COMBAT_EASE.UI.AllyWarning", { count: allyCount })
            )}</div>`
          : "";

      const enemyCount = preview.enemies.length;
      const totalCount = preview.allAffected.length;

      return `
        <div class="pce-preview-box is-splash">
          <div class="pce-preview-header">
            <span><i class="fa-solid fa-burst"></i> ${escapeHtml(title)}</span>
            <span>${totalCount}</span>
          </div>
          ${warning}
          <div class="pce-preview-list">${pills}</div>
          ${emptyMsg}
          <div class="pce-preview-actions">
            <button type="button" class="pce-preview-btn" data-action="targetPreviewAll">
              ${escapeHtml(game.i18n.format("PF2E_COMBAT_EASE.UI.TargetAllPreview", { count: totalCount }))}
            </button>
            ${
              enemyCount > 0 && enemyCount < totalCount
                ? `<button type="button" class="pce-preview-btn" data-action="targetPreviewEnemies">
                    ${escapeHtml(game.i18n.format("PF2E_COMBAT_EASE.UI.TargetEnemiesPreview", { count: enemyCount }))}
                  </button>`
                : ""
            }
          </div>
        </div>
      `;
    }

    if (preview.mode === "chain") {
      const title = game.i18n.format("PF2E_COMBAT_EASE.UI.PreviewTitleChain", {
        radius: preview.hopRadiusFeet
      });
      if (preview.chain.length === 0) {
        return `
          <div class="pce-preview-box">
            <div class="pce-preview-header">
              <span><i class="fa-solid fa-bolt"></i> ${escapeHtml(title)}</span>
            </div>
            <div class="pce-muted">${escapeHtml(game.i18n.localize("PF2E_COMBAT_EASE.UI.PreviewEmpty"))}</div>
          </div>
        `;
      }

      const pills = preview.chain
        .map((node) => {
          const distText = `${node.hopDistance} ${game.i18n.localize("PF2E_COMBAT_EASE.UI.FeetShort")}`;
          return `<span class="pce-preview-pill">#${node.index} ${escapeHtml(node.token.name)} <small>(${escapeHtml(distText)})</small></span>`;
        })
        .join("");

      const candHtml =
        preview.tailCandidates.length > 0
          ? `<div class="pce-muted">${escapeHtml(
              game.i18n.localize("PF2E_COMBAT_EASE.UI.ChainCandidates")
            )} ${preview.tailCandidates.map((c) => `${escapeHtml(c.token.name)} (${c.distance})`).join(", ")}</div>`
          : "";

      return `
        <div class="pce-preview-box">
          <div class="pce-preview-header">
            <span><i class="fa-solid fa-bolt"></i> ${escapeHtml(title)}</span>
            <span>${preview.chain.length}</span>
          </div>
          <div class="pce-preview-list">${pills}</div>
          ${candHtml}
          <div class="pce-preview-actions">
            <button type="button" class="pce-preview-btn" data-action="targetPreviewAll">
              ${escapeHtml(
                game.i18n.format("PF2E_COMBAT_EASE.UI.TargetAllPreview", {
                  count: preview.chain.length
                })
              )}
            </button>
          </div>
        </div>
      `;
    }

    if (preview.mode === "area") {
      const title = game.i18n.format("PF2E_COMBAT_EASE.UI.PreviewTitleArea", {
        shape: preview.shape,
        radius: preview.radiusFeet
      });
      const totalCount = preview.allAffected.length;
      const enemyCount = preview.enemies.length;
      const allyCount = preview.allies.length;
      const pills = preview.allAffected
        .map((item) => {
          const cls = `pce-preview-pill ${item.relation === "ally" ? "is-ally" : ""}`;
          return `<span class="${cls}">${escapeHtml(item.token.name)} <small>(${item.distance} ${escapeHtml(
            game.i18n.localize("PF2E_COMBAT_EASE.UI.FeetShort")
          )})</small></span>`;
        })
        .join("");
      const warning =
        allyCount > 0
          ? `<div class="pce-preview-warning"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(
              game.i18n.format("PF2E_COMBAT_EASE.UI.AllyWarning", { count: allyCount })
            )}</div>`
          : "";

      return `
        <div class="pce-preview-box is-area">
          <div class="pce-preview-header">
            <span><i class="fa-solid fa-circle-dot"></i> ${escapeHtml(title)}</span>
            <span>${totalCount}</span>
          </div>
          ${warning}
          <div class="pce-preview-list">${pills}</div>
          ${
            totalCount === 0
              ? `<div class="pce-muted">${escapeHtml(game.i18n.localize("PF2E_COMBAT_EASE.UI.PreviewEmpty"))}</div>`
              : `<div class="pce-preview-actions">
                  <button type="button" class="pce-preview-btn" data-action="targetPreviewAll">
                    ${escapeHtml(game.i18n.format("PF2E_COMBAT_EASE.UI.TargetAllPreview", { count: totalCount }))}
                  </button>
                  ${
                    enemyCount > 0 && enemyCount < totalCount
                      ? `<button type="button" class="pce-preview-btn" data-action="targetPreviewEnemies">
                          ${escapeHtml(
                            game.i18n.format("PF2E_COMBAT_EASE.UI.TargetEnemiesPreview", { count: enemyCount })
                          )}
                        </button>`
                      : ""
                  }
                </div>`
          }
        </div>
      `;
    }

    return "";
  }

  /* -------------------------------------------- */
  /* ApplicationV2 Actions                        */
  /* -------------------------------------------- */

  static async #onToggleFilterMode() {
    const current = getSetting(SETTINGS.FILTER_MODE);
    const next =
      current === FILTER_MODES.HELD_ONLY ? FILTER_MODES.NOT_STOWED : FILTER_MODES.HELD_ONLY;
    await setSetting(SETTINGS.FILTER_MODE, next);
    this.render();
  }

  static #onTargetNearest() {
    const sourceToken = this.getActiveToken();
    if (!sourceToken) return;
    targetNearestEnemy(sourceToken, {
      ignoreDefeated: getSetting(SETTINGS.IGNORE_DEFEATED)
    });
  }

  static #onClearTargets() {
    clearUserTargets();
  }

  static #onToggleTarget(event, target) {
    const tokenId = target?.dataset?.tokenId;
    const token = canvas?.tokens?.get(tokenId);
    if (!token) return;
    toggleTokenTarget(token, { exclusive: false });
  }

  static async #onRollStrike(event, target) {
    const strikeId = target?.dataset?.strikeId;
    const variantIdx = Number(target?.dataset?.variantIndex ?? 0);
    const strike = this.#lastState.strikes.find((s) => s.id === strikeId);
    if (!strike) return;

    const variant = strike.variants?.[variantIdx];
    if (variant?.rollRef && typeof variant.rollRef.roll === "function") {
      await variant.rollRef.roll({ event });
      return;
    }
    if (typeof strike.strikeRef?.roll === "function") {
      await strike.strikeRef.roll({ event, altUsage: null });
    }
  }

  static async #onDrawItem(event, target) {
    const itemId = target?.dataset?.itemId;
    const actor = this.getActiveToken()?.actor;
    const item = actor?.items?.get(itemId);
    if (!item) return;

    const hands = Number(item.system?.usage?.hands ?? 1) || 1;
    await item.update({
      "system.equipped.carryType": "held",
      "system.equipped.handsHeld": hands
    });
  }

  static async #onCastSpell(event, target) {
    const spellId = target?.dataset?.spellId;
    const spellInfo = this.#lastState.spells.find((sp) => sp.id === spellId);
    if (!spellInfo?.spellRef) return;

    const { spellRef, entryRef } = spellInfo;
    if (typeof entryRef?.cast === "function") {
      await entryRef.cast(spellRef, { level: spellRef.rank ?? spellRef.level });
      return;
    }
    if (typeof spellRef.toMessage === "function") {
      await spellRef.toMessage(event);
    }
  }

  static #onPinPreview(event, target) {
    const kind = target?.dataset?.previewKind;
    const id = target?.dataset?.strikeId ?? target?.dataset?.spellId ?? null;
    if (!kind) return;

    const same =
      this.#pinnedSpec &&
      this.#pinnedSpec.kind === kind &&
      (this.#pinnedSpec.id ?? null) === (id ?? null);

    this.#pinnedSpec = same ? null : { kind, id };
    this.render();
  }

  static #onTargetPreviewAll() {
    const preview = this.#lastState.activePreview;
    if (!preview?.allAffected?.length) return;
    setUserTargets(preview.allAffected.map((a) => a.token));
  }

  static #onTargetPreviewEnemies() {
    const preview = this.#lastState.activePreview;
    if (!preview?.enemies?.length) return;
    setUserTargets(preview.enemies.map((a) => a.token));
  }
}
