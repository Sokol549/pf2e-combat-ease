/**
 * Spatial & PF2e grid geometry helpers compatible with Foundry VTT v14
 * (including multi-level/elevation tokens and multi-square Large/Huge tokens).
 */

/**
 * Get the grid size in pixels and distance per grid square (defaults to 100px / 5ft).
 */
export function getGridMetrics(scene = canvas?.scene) {
  const grid = scene?.grid ?? canvas?.grid;
  const size = Number(grid?.size) || 100;
  const distance = Number(grid?.distance) || 5;
  return { size, distance, grid };
}

/**
 * Return the token's center point in canvas pixels + elevation.
 */
export function getTokenCenter(token) {
  if (!token) return { x: 0, y: 0, elevation: 0 };
  if (token.center && typeof token.center.x === "number") {
    return {
      x: token.center.x,
      y: token.center.y,
      elevation: Number(token.document?.elevation ?? token.elevation ?? 0)
    };
  }
  const { size } = getGridMetrics();
  const w = Number(token.w ?? (token.document?.width ?? 1) * size);
  const h = Number(token.h ?? (token.document?.height ?? 1) * size);
  const x = Number(token.x ?? token.document?.x ?? 0);
  const y = Number(token.y ?? token.document?.y ?? 0);
  return {
    x: x + w / 2,
    y: y + h / 2,
    elevation: Number(token.document?.elevation ?? token.elevation ?? 0)
  };
}

/**
 * Return all grid square centers occupied by a token (handles 1x1, 2x2, 3x3, etc.).
 */
export function getTokenOccupiedSquares(token, scene = canvas?.scene) {
  const { size } = getGridMetrics(scene);
  const widthSquares = Math.max(1, Math.round(Number(token?.document?.width ?? token?.width ?? 1)));
  const heightSquares = Math.max(1, Math.round(Number(token?.document?.height ?? token?.height ?? 1)));
  const baseX = Number(token?.x ?? token?.document?.x ?? 0);
  const baseY = Number(token?.y ?? token?.document?.y ?? 0);
  const elevation = Number(token?.document?.elevation ?? token?.elevation ?? 0);

  const squares = [];
  for (let dx = 0; dx < widthSquares; dx++) {
    for (let dy = 0; dy < heightSquares; dy++) {
      squares.push({
        x: baseX + (dx + 0.5) * size,
        y: baseY + (dy + 0.5) * size,
        elevation
      });
    }
  }
  return squares;
}

/**
 * Check if two tokens belong to compatible scene levels in Foundry v14 (if levels are defined).
 */
export function areTokensOnSameLevel(tokenA, tokenB) {
  const levelA = tokenA?.document?.level;
  const levelB = tokenB?.document?.level;
  if (levelA != null && levelB != null && levelA !== levelB) {
    return false;
  }
  return true;
}

/**
 * Compute PF2e grid distance between two points (using Foundry's grid.measurePath when available,
 * with PF2e 5-10-5 diagonal fallback).
 */
export function measurePointDistanceFeet(pointA, pointB, scene = canvas?.scene) {
  const { size, distance, grid } = getGridMetrics(scene);
  const elevDiff = Math.abs((pointA.elevation ?? 0) - (pointB.elevation ?? 0));

  if (grid && typeof grid.measurePath === "function") {
    try {
      const result = grid.measurePath([
        { x: pointA.x, y: pointA.y, elevation: pointA.elevation ?? 0 },
        { x: pointB.x, y: pointB.y, elevation: pointB.elevation ?? 0 }
      ]);
      if (typeof result?.distance === "number" && !Number.isNaN(result.distance)) {
        return Math.round(result.distance);
      }
    } catch {
      // Fallback to 2D measurePath + vertical max below if 3D point shape differs
      try {
        const result2d = grid.measurePath([
          { x: pointA.x, y: pointA.y },
          { x: pointB.x, y: pointB.y }
        ]);
        if (typeof result2d?.distance === "number" && !Number.isNaN(result2d.distance)) {
          return Math.round(Math.max(result2d.distance, elevDiff));
        }
      } catch {
        // Use fallback PF2e math
      }
    }
  }

  // PF2e 5-10-5 diagonal rule fallback
  const gx = Math.round(Math.abs(pointA.x - pointB.x) / size);
  const gy = Math.round(Math.abs(pointA.y - pointB.y) / size);
  const straight = Math.abs(gx - gy);
  const diag = Math.min(gx, gy);
  const diagCost = Math.floor(diag * 1.5) * distance;
  const horiz = straight * distance + diagCost;
  return Math.round(Math.max(horiz, elevDiff));
}

/**
 * Shortest PF2e distance in feet between any occupied squares of tokenA and tokenB.
 */
export function tokenDistanceFeet(tokenA, tokenB, scene = canvas?.scene) {
  if (!tokenA || !tokenB) return Infinity;
  if (tokenA.id && tokenB.id && tokenA.id === tokenB.id) return 0;

  // Use PF2e's native Token#distanceTo if available and same level
  if (typeof tokenA.distanceTo === "function" && areTokensOnSameLevel(tokenA, tokenB)) {
    try {
      const d = tokenA.distanceTo(tokenB);
      if (typeof d === "number" && !Number.isNaN(d)) {
        const elevDiff = Math.abs(
          Number(tokenA.document?.elevation ?? 0) - Number(tokenB.document?.elevation ?? 0)
        );
        return Math.round(Math.max(d, elevDiff));
      }
    } catch {
      // Fall through to grid calculation
    }
  }

  const squaresA = getTokenOccupiedSquares(tokenA, scene);
  const squaresB = getTokenOccupiedSquares(tokenB, scene);

  let minDist = Infinity;
  for (const sqA of squaresA) {
    for (const sqB of squaresB) {
      const d = measurePointDistanceFeet(sqA, sqB, scene);
      if (d < minDist) minDist = d;
    }
  }
  return minDist;
}

/**
 * Determine whether a token should be considered defeated/dead.
 */
export function isTokenDefeated(token) {
  if (!token) return true;
  if (token.combatant?.isDefeated) return true;
  const actor = token.actor;
  if (!actor) return false;
  if (actor.statuses?.has?.("dead")) return true;
  const hp = actor.system?.attributes?.hp;
  if (hp && typeof hp.value === "number" && hp.value <= 0 && actor.type === "npc") {
    return true;
  }
  return false;
}

/**
 * Determine disposition relationship between sourceToken and candidateToken.
 * Returns: "enemy" | "ally" | "neutral"
 */
export function getTokenRelation(sourceToken, candidateToken) {
  if (!sourceToken || !candidateToken) return "neutral";
  if (sourceToken.id === candidateToken.id) return "ally";

  const srcDisp = Number(sourceToken.document?.disposition ?? 0);
  const tgtDisp = Number(candidateToken.document?.disposition ?? 0);

  if (srcDisp === 0 || tgtDisp === 0) return "neutral";
  return srcDisp === tgtDisp ? "ally" : "enemy";
}

/**
 * Filter candidate tokens on the scene (visible, alive if ignoreDefeated, same level).
 */
export function getEligibleTokens(allTokens, { sourceToken = null, ignoreDefeated = true, checkVisibility = true } = {}) {
  return (allTokens ?? []).filter((token) => {
    if (!token || !token.actor) return false;
    if (token.document?.hidden && !game?.user?.isGM) return false;
    if (checkVisibility && token.visible === false && !game?.user?.isGM) return false;
    if (ignoreDefeated && isTokenDefeated(token)) return false;
    if (sourceToken && !areTokensOnSameLevel(sourceToken, token)) return false;
    return true;
  });
}

/**
 * Calculate grid square top-left coordinates within `radiusFeet` of `primaryTargets` for splash highlighting.
 */
export function getSplashHighlightSquares(primaryTargets, radiusFeet = 5, scene = canvas?.scene) {
  const { size, distance } = getGridMetrics(scene);
  const steps = Math.max(1, Math.round(radiusFeet / distance));
  const seen = new Set();
  const cells = [];

  for (const target of primaryTargets) {
    const squares = getTokenOccupiedSquares(target, scene);
    for (const sq of squares) {
      for (let gx = -steps; gx <= steps; gx++) {
        for (let gy = -steps; gy <= steps; gy++) {
          const cx = sq.x + gx * size;
          const cy = sq.y + gy * size;
          const d = measurePointDistanceFeet(sq, { x: cx, y: cy, elevation: sq.elevation }, scene);
          if (d <= radiusFeet) {
            // Snap to grid top-left
            const tlX = Math.floor(cx / size) * size;
            const tlY = Math.floor(cy / size) * size;
            const key = `${tlX}:${tlY}`;
            if (!seen.has(key)) {
              seen.add(key);
              cells.push({ x: tlX, y: tlY, isPrimary: gx === 0 && gy === 0 });
            }
          }
        }
      }
    }
  }
  return cells;
}

/**
 * Compute Splash targets around primary target(s) (e.g., Alchemist Bomb 5ft or Expanded Splash 10ft).
 * In PF2e, splash hits the primary target AND all creatures within `radiusFeet` of the target.
 */
export function findSplashTargets(primaryTargets, allTokens, radiusFeet = 5, options = {}) {
  const {
    sourceToken = null,
    ignoreDefeated = true,
    includeCaster = true,
    scene = canvas?.scene
  } = options;

  const primaries = (primaryTargets ?? []).filter(Boolean);
  if (primaries.length === 0) {
    return {
      mode: "splash",
      radiusFeet,
      primaries: [],
      splashHits: [],
      enemies: [],
      allies: [],
      neutrals: [],
      allAffected: [],
      highlightSquares: []
    };
  }

  const primaryIds = new Set(primaries.map((t) => t.id));
  const eligible = getEligibleTokens(allTokens, {
    sourceToken: primaries[0],
    ignoreDefeated
  });

  const splashHits = [];
  for (const candidate of eligible) {
    if (primaryIds.has(candidate.id)) continue;
    if (!includeCaster && sourceToken && candidate.id === sourceToken.id) continue;

    let minDist = Infinity;
    for (const primary of primaries) {
      const d = tokenDistanceFeet(primary, candidate, scene);
      if (d < minDist) minDist = d;
    }

    if (minDist <= radiusFeet) {
      const relation = getTokenRelation(sourceToken, candidate);
      splashHits.push({
        token: candidate,
        distance: minDist,
        relation
      });
    }
  }

  splashHits.sort((a, b) => a.distance - b.distance);

  const allAffected = [
    ...primaries.map((t) => ({
      token: t,
      distance: 0,
      isPrimary: true,
      relation: getTokenRelation(sourceToken, t)
    })),
    ...splashHits.map((h) => ({ ...h, isPrimary: false }))
  ];

  return {
    mode: "splash",
    radiusFeet,
    primaries,
    splashHits,
    enemies: allAffected.filter((x) => x.relation === "enemy"),
    allies: allAffected.filter((x) => x.relation === "ally"),
    neutrals: allAffected.filter((x) => x.relation === "neutral"),
    allAffected,
    highlightSquares: getSplashHighlightSquares(primaries, radiusFeet, scene)
  };
}

/**
 * Compute Chain Lightning / chain jump sequence and reachable branching candidates.
 * Starts from `startTarget` (or nearest valid enemy to `sourceToken` if none targeted),
 * and jumps up to `maxHopFeet` (default 30 ft) per hop without repeating targets.
 */
export function findChainTargets(startTarget, allTokens, maxHopFeet = 30, options = {}) {
  const {
    sourceToken = null,
    ignoreDefeated = true,
    includeNeutrals = true,
    includeAllies = false,
    maxTargets = Infinity,
    initialRangeFeet = 500,
    scene = canvas?.scene
  } = options;

  const eligible = getEligibleTokens(allTokens, {
    sourceToken: startTarget ?? sourceToken,
    ignoreDefeated
  }).filter((t) => {
    if (sourceToken && t.id === sourceToken.id) return false;
    const rel = getTokenRelation(sourceToken, t);
    if (rel === "ally" && !includeAllies) return false;
    if (rel === "neutral" && !includeNeutrals) return false;
    if (sourceToken && initialRangeFeet < Infinity) {
      // Only enforce initial range on the first pick if no startTarget was explicitly picked
      if (!startTarget && tokenDistanceFeet(sourceToken, t, scene) > initialRangeFeet) return false;
    }
    return true;
  });

  let first = startTarget;
  if (!first && eligible.length > 0 && sourceToken) {
    // Pick nearest enemy first, then neutral
    const sorted = [...eligible].sort((a, b) => {
      const relA = getTokenRelation(sourceToken, a) === "enemy" ? 0 : 1;
      const relB = getTokenRelation(sourceToken, b) === "enemy" ? 0 : 1;
      if (relA !== relB) return relA - relB;
      return tokenDistanceFeet(sourceToken, a, scene) - tokenDistanceFeet(sourceToken, b, scene);
    });
    first = sorted[0];
  }

  if (!first) {
    return {
      mode: "chain",
      hopRadiusFeet: maxHopFeet,
      chain: [],
      edges: [],
      tailCandidates: [],
      allAffected: []
    };
  }

  const visited = new Set([first.id]);
  const chain = [
    {
      index: 1,
      token: first,
      hopDistance: sourceToken ? tokenDistanceFeet(sourceToken, first, scene) : 0,
      relation: getTokenRelation(sourceToken, first)
    }
  ];
  const edges = [];

  if (sourceToken) {
    edges.push({
      from: sourceToken,
      to: first,
      distance: tokenDistanceFeet(sourceToken, first, scene),
      isInitial: true
    });
  }

  // Greedy nearest-neighbor chain expansion; prefers enemies over neutrals
  let current = first;
  while (chain.length < maxTargets) {
    const candidates = eligible
      .filter((t) => !visited.has(t.id))
      .map((t) => ({
        token: t,
        distance: tokenDistanceFeet(current, t, scene),
        relation: getTokenRelation(sourceToken, t)
      }))
      .filter((c) => c.distance <= maxHopFeet)
      .sort((a, b) => {
        const relA = a.relation === "enemy" ? 0 : 1;
        const relB = b.relation === "enemy" ? 0 : 1;
        if (relA !== relB) return relA - relB;
        return a.distance - b.distance;
      });

    if (candidates.length === 0) break;

    const next = candidates[0];
    visited.add(next.token.id);
    chain.push({
      index: chain.length + 1,
      token: next.token,
      hopDistance: next.distance,
      relation: next.relation
    });
    edges.push({
      from: current,
      to: next.token,
      distance: next.distance,
      isInitial: false
    });
    current = next.token;
  }

  // Also show any unvisited eligible tokens within maxHopFeet of ANY node in the chain
  // (especially the tail or intermediate nodes where a player might branch)
  const tail = chain[chain.length - 1]?.token ?? first;
  const tailCandidates = eligible
    .filter((t) => !visited.has(t.id))
    .map((t) => ({
      token: t,
      distance: tokenDistanceFeet(tail, t, scene),
      relation: getTokenRelation(sourceToken, t)
    }))
    .filter((c) => c.distance <= maxHopFeet)
    .sort((a, b) => a.distance - b.distance);

  return {
    mode: "chain",
    hopRadiusFeet: maxHopFeet,
    chain,
    edges,
    tailCandidates,
    allAffected: chain.map((c) => ({
      token: c.token,
      distance: c.hopDistance,
      index: c.index,
      relation: c.relation
    }))
  };
}

/**
 * Compute burst/emanation AoE targets around a center token (primary target for burst, caster for emanation).
 */
export function findAreaTargets(centerToken, allTokens, radiusFeet = 20, options = {}) {
  const {
    sourceToken = null,
    shape = "burst",
    ignoreDefeated = true,
    includeCenter = true,
    scene = canvas?.scene
  } = options;

  if (!centerToken) {
    return {
      mode: "area",
      shape,
      radiusFeet,
      centerToken: null,
      allAffected: [],
      enemies: [],
      allies: [],
      highlightSquares: []
    };
  }

  const eligible = getEligibleTokens(allTokens, {
    sourceToken: centerToken,
    ignoreDefeated
  });

  const affected = [];
  for (const t of eligible) {
    if (!includeCenter && t.id === centerToken.id) continue;
    const d = tokenDistanceFeet(centerToken, t, scene);
    if (d <= radiusFeet) {
      affected.push({
        token: t,
        distance: d,
        relation: getTokenRelation(sourceToken, t),
        isPrimary: t.id === centerToken.id
      });
    }
  }

  affected.sort((a, b) => a.distance - b.distance);

  return {
    mode: "area",
    shape,
    radiusFeet,
    centerToken,
    allAffected: affected,
    enemies: affected.filter((x) => x.relation === "enemy"),
    allies: affected.filter((x) => x.relation === "ally"),
    highlightSquares: getSplashHighlightSquares([centerToken], radiusFeet, scene)
  };
}
