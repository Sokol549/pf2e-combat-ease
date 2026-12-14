import {
  getEligibleTokens,
  getTokenRelation,
  tokenDistanceFeet
} from "./geometry.mjs";

/**
 * Atomically replace `game.user.targets` with the provided list of tokens.
 */
export function setUserTargets(tokens) {
  const valid = (tokens ?? []).filter(Boolean);
  const ids = valid.map((t) => t.id).filter(Boolean);

  if (typeof game.user?.updateTokenTargets === "function") {
    game.user.updateTokenTargets(ids);
    return valid;
  }

  for (const existing of Array.from(game.user?.targets ?? [])) {
    existing.setTarget(false, { releaseOthers: false, groupSelection: true });
  }
  for (let i = 0; i < valid.length; i++) {
    valid[i].setTarget(true, {
      releaseOthers: i === 0,
      groupSelection: i < valid.length - 1
    });
  }
  return valid;
}

/**
 * Toggle a single token in `game.user.targets`.
 */
export function toggleTokenTarget(token, { exclusive = false } = {}) {
  if (!token) return;
  const isTargeted = game.user?.targets?.has?.(token) ?? false;
  if (exclusive) {
    token.setTarget(!isTargeted, { releaseOthers: true, groupSelection: false });
  } else {
    token.setTarget(!isTargeted, { releaseOthers: false, groupSelection: false });
  }
}

/**
 * Clear all targets for the current user.
 */
export function clearUserTargets() {
  setUserTargets([]);
}

/**
 * Find and target the nearest visible hostile token relative to `sourceToken`.
 */
export function targetNearestEnemy(sourceToken, { ignoreDefeated = true } = {}) {
  if (!sourceToken || !canvas?.tokens) return null;

  const eligible = getEligibleTokens(canvas.tokens.placeables, {
    sourceToken,
    ignoreDefeated
  });

  let nearest = null;
  let minDistance = Infinity;

  for (const candidate of eligible) {
    if (candidate.id === sourceToken.id) continue;
    if (getTokenRelation(sourceToken, candidate) !== "enemy") continue;
    const d = tokenDistanceFeet(sourceToken, candidate);
    if (d < minDistance) {
      minDistance = d;
      nearest = candidate;
    }
  }

  if (nearest) {
    setUserTargets([nearest]);
  }
  return nearest;
}

/**
 * Briefly ping/highlight a token on the canvas when hovering its chip in the HUD.
 */
export function highlightTokenOnCanvas(token, active) {
  if (!token) return;
  try {
    if (active) {
      token._onHoverIn?.(new PointerEvent("pointerover"), { hoverOutOthers: false });
    } else {
      token._onHoverOut?.(new PointerEvent("pointerout"));
    }
  } catch {
    // Ignore hover API differences
  }
}
