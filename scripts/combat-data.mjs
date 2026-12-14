import {
  CHAIN_NAME_PATTERNS,
  CHAIN_SPELL_SLUGS,
  EXPANDED_SPLASH_SLUGS,
  FILTER_MODES
} from "./constants.mjs";
import {
  getEligibleTokens,
  getTokenRelation,
  tokenDistanceFeet
} from "./geometry.mjs";

const PHYSICAL_ITEM_TYPES = new Set([
  "weapon",
  "consumable",
  "equipment",
  "armor",
  "shield",
  "treasure",
  "backpack"
]);

/**
 * Extract normalized trait slugs from a PF2e item or strike.
 */
export function extractTraitSlugs(source) {
  if (!source) return [];
  const raw = source.traits ?? source.system?.traits?.value ?? [];
  if (raw instanceof Set) {
    return Array.from(raw).map((t) => String(t).toLowerCase());
  }
  if (Array.isArray(raw)) {
    return raw
      .map((t) => (typeof t === "string" ? t : t?.name ?? t?.slug ?? ""))
      .filter(Boolean)
      .map((t) => t.toLowerCase());
  }
  return [];
}

/**
 * Determine whether an item is inside a bag/backpack/container or stowed/dropped.
 */
export function isItemInBag(item) {
  if (!item) return false;
  if (item.isStowed === true) return true;
  if (item.container != null) return true;
  if (item.system?.containerId != null && item.system.containerId !== "") return true;

  const carryType = item.carryType ?? item.system?.equipped?.carryType;
  if (carryType === "stowed" || carryType === "dropped") return true;

  return false;
}

/**
 * Determine whether an actor has Expanded Splash (10 ft splash radius).
 */
export function getActorSplashRadius(actor, baseRadius = 5) {
  if (!actor?.items) return baseRadius;
  const hasExpanded = actor.items.some((item) => {
    const slug = String(item.slug ?? "").toLowerCase();
    const name = String(item.name ?? "").toLowerCase();
    return (
      EXPANDED_SPLASH_SLUGS.has(slug) ||
      name.includes("expanded splash") ||
      name.includes("расширенные брызги")
    );
  });
  return hasExpanded ? Math.max(baseRadius, 10) : baseRadius;
}

/**
 * Determine whether a strike/item has the Splash property (e.g. alchemical bombs).
 */
export function isSplashStrike(strike, item) {
  const strikeTraits = extractTraitSlugs(strike);
  const itemTraits = extractTraitSlugs(item);
  if (strikeTraits.includes("splash") || itemTraits.includes("splash")) return true;
  if (Number(item?.system?.splashDamage?.value ?? 0) > 0) return true;

  // Check PF2e item category / group for bombs with splash
  const group = String(item?.group ?? item?.system?.group ?? "").toLowerCase();
  if (group === "bomb" && (itemTraits.includes("alchemical") || strikeTraits.includes("alchemical"))) {
    return true;
  }
  return false;
}

/**
 * Check if a strike has depleted consumable/ammunition quantity.
 */
function isOutOfStock(item) {
  if (!item) return false;
  if (item.type === "consumable" && typeof item.quantity === "number" && item.quantity <= 0) {
    return true;
  }
  return false;
}

/**
 * Format signed modifier like +14 or -1.
 */
export function formatSigned(value) {
  const num = Number(value ?? 0);
  return num >= 0 ? `+${num}` : `${num}`;
}

/**
 * Build a clean, bag-free list of combat strikes for an actor.
 */
export function getCombatStrikes(actor, options = {}) {
  const {
    filterMode = FILTER_MODES.HELD_ONLY,
    baseSplashRadius = 5
  } = options;

  if (!actor) return { strikes: [], stowedFilteredCount: 0, wornFilteredCount: 0 };

  const rawActions = Array.isArray(actor.system?.actions) ? actor.system.actions : [];
  const actorSplashRadius = getActorSplashRadius(actor, baseSplashRadius);

  const strikes = [];
  let stowedFilteredCount = 0;
  let wornFilteredCount = 0;

  for (const action of rawActions) {
    if (!action || (action.type && action.type !== "strike")) continue;
    if (action.visible === false) continue;

    const item = action.item ?? null;

    // Never allow attacks from inside a bag / backpack / stowed container
    if (isItemInBag(item)) {
      stowedFilteredCount++;
      continue;
    }

    if (isOutOfStock(item)) {
      continue;
    }

    const isPhysical = item && PHYSICAL_ITEM_TYPES.has(item.type);
    const carryType = item?.carryType ?? item?.system?.equipped?.carryType;
    const isUnarmedOrNpc = !item || item.type === "melee" || !isPhysical;
    const isReady = action.ready !== false;

    let carryStatus = "ready";
    if (!isUnarmedOrNpc) {
      if (carryType === "held" || isReady) {
        carryStatus = "held";
      } else if (carryType === "worn") {
        carryStatus = "worn";
      } else {
        carryStatus = isReady ? "held" : "worn";
      }
    }

    if (filterMode === FILTER_MODES.HELD_ONLY && (carryStatus === "worn" || !isReady)) {
      wornFilteredCount++;
      continue;
    }

    const traits = extractTraitSlugs(action);
    const splash = isSplashStrike(action, item);
    const rangeIncrement = Number(
      item?.system?.range ??
      action.range?.increment ??
      action.range ??
      0
    );
    const isRanged = Boolean(
      action.isRanged ||
      rangeIncrement > 0 ||
      traits.includes("thrown") ||
      traits.some((t) => t.startsWith("thrown-"))
    );

    const rawVariants = Array.isArray(action.variants) ? action.variants : [];
    const totalMod = Number(action.totalModifier ?? action.modifier ?? 0);
    const isAgile = traits.includes("agile");
    const step = isAgile ? 4 : 5;

    const variants = rawVariants.length > 0
      ? rawVariants.slice(0, 3).map((v, idx) => ({
          index: idx,
          label: idx === 0
            ? formatSigned(totalMod)
            : `${formatSigned(totalMod - idx * step)}`,
          title: v.label ?? `MAP ${idx}`,
          rollRef: v
        }))
      : [
          { index: 0, label: formatSigned(totalMod), title: "Strike", rollRef: null },
          { index: 1, label: formatSigned(totalMod - step), title: `MAP -${step}`, rollRef: null },
          { index: 2, label: formatSigned(totalMod - step * 2), title: `MAP -${step * 2}`, rollRef: null }
        ];

    strikes.push({
      id: action.slug ?? item?.id ?? action.label,
      slug: action.slug ?? item?.slug ?? "",
      itemId: item?.id ?? null,
      label: action.label ?? item?.name ?? "Strike",
      img: item?.img ?? action.imageUrl ?? "icons/svg/sword.svg",
      modifier: formatSigned(totalMod),
      totalModifier: totalMod,
      traits: traits.slice(0, 5),
      isSplash: splash,
      splashRadius: splash ? actorSplashRadius : 0,
      isRanged,
      rangeFeet: rangeIncrement || null,
      carryStatus,
      needsDraw: carryStatus === "worn" && !isReady,
      variants,
      strikeRef: action,
      itemRef: item
    });
  }

  return { strikes, stowedFilteredCount, wornFilteredCount };
}

/**
 * Determine if a spell is a chain spell (e.g. Chain Lightning / Electric Arc) or AoE/combat spell.
 */
export function classifySpell(spell, defaultChainHopFeet = 30) {
  const slug = String(spell?.slug ?? "").toLowerCase();
  const name = String(spell?.name ?? "");
  const traits = extractTraitSlugs(spell);

  const isElectricArc =
    slug === "electric-arc" ||
    /electric\s+arc/i.test(name) ||
    /электрическ(ая|ой)\s+дуг/i.test(name);

  const isChain =
    CHAIN_SPELL_SLUGS.has(slug) ||
    CHAIN_NAME_PATTERNS.some((rx) => rx.test(name));

  const area = spell?.system?.area ?? null;
  const areaRadius = Number(area?.value ?? 0);
  const areaShape = area?.type ? String(area.type).toLowerCase() : null;
  const isArea = areaRadius > 0 && Boolean(areaShape);

  const hasDamage = Object.keys(spell?.system?.damage ?? {}).length > 0;
  const hasDefense = Boolean(spell?.system?.defense?.save || spell?.system?.defense?.passive);
  const isAttack = traits.includes("attack");
  const isCombat = isChain || isArea || hasDamage || hasDefense || isAttack;

  const rawRange = String(spell?.system?.range?.value ?? "");
  const rangeMatch = rawRange.match(/(\d+)/);
  const rangeFeet = rangeMatch ? Number(rangeMatch[1]) : 30;

  return {
    isCombat,
    isChain,
    chainMode: isElectricArc ? "arc" : isChain ? "chain" : null,
    chainMaxTargets: isElectricArc ? 2 : Infinity,
    chainHopFeet: defaultChainHopFeet,
    isArea,
    areaShape,
    areaRadius,
    rangeFeet,
    traits
  };
}

/**
 * Extract ready combat/chain/AoE spells from a PF2e actor.
 */
export function getCombatSpells(actor, { chainHopFeet = 30 } = {}) {
  if (!actor) return [];

  const spells = [];
  const seenIds = new Set();
  const entries = actor.spellcasting?.contents ?? Array.from(actor.spellcasting ?? []);

  for (const entry of entries) {
    if (!entry || entry.isRitual) continue;

    // Build set of unexpended spell IDs for prepared non-flexible casters
    let availablePreparedIds = null;
    if (entry.isPrepared && !entry.isFlexible && entry.system?.slots) {
      availablePreparedIds = new Set();
      for (const slotGroup of Object.values(entry.system.slots)) {
        const prepared = Array.isArray(slotGroup?.prepared)
          ? slotGroup.prepared
          : Object.values(slotGroup?.prepared ?? {});
        for (const p of prepared) {
          if (p?.id && !p.expended) {
            availablePreparedIds.add(p.id);
          }
        }
      }
    }

    const entrySpells = entry.spells?.contents ?? Array.from(entry.spells ?? []);
    for (const spell of entrySpells) {
      if (!spell || seenIds.has(spell.id)) continue;

      const isCantrip = Boolean(spell.isCantrip || extractTraitSlugs(spell).includes("cantrip"));
      if (availablePreparedIds && !isCantrip && !availablePreparedIds.has(spell.id)) {
        continue;
      }

      const info = classifySpell(spell, chainHopFeet);
      if (!info.isCombat) continue;

      seenIds.add(spell.id);
      spells.push({
        id: spell.id,
        slug: spell.slug ?? "",
        name: spell.name,
        img: spell.img ?? "icons/svg/lightning.svg",
        rank: Number(spell.rank ?? spell.level ?? spell.system?.level?.value ?? 0),
        isCantrip,
        entryId: entry.id,
        entryRef: entry,
        spellRef: spell,
        ...info
      });
    }
  }

  // Fallback for actors with standalone spell items (rare NPCs/custom)
  if (spells.length === 0 && actor.itemTypes?.spell) {
    for (const spell of actor.itemTypes.spell) {
      if (!spell || seenIds.has(spell.id)) continue;
      const info = classifySpell(spell, chainHopFeet);
      if (!info.isCombat) continue;
      seenIds.add(spell.id);
      spells.push({
        id: spell.id,
        slug: spell.slug ?? "",
        name: spell.name,
        img: spell.img ?? "icons/svg/lightning.svg",
        rank: Number(spell.rank ?? spell.level ?? spell.system?.level?.value ?? 0),
        isCantrip: Boolean(spell.isCantrip),
        entryId: null,
        entryRef: null,
        spellRef: spell,
        ...info
      });
    }
  }

  // Sort: Chain spells first, then AoE spells, then by rank descending
  spells.sort((a, b) => {
    if (a.isChain !== b.isChain) return a.isChain ? -1 : 1;
    if (a.isArea !== b.isArea) return a.isArea ? -1 : 1;
    return b.rank - a.rank;
  });

  return spells;
}

/**
 * Return nearby visible tokens for the Quick Target strip, sorted by distance (enemies first).
 */
export function getNearbyTargetList(sourceToken, allTokens, options = {}) {
  const {
    ignoreDefeated = true,
    showAllies = false,
    targetedIds = new Set(),
    scene = canvas?.scene
  } = options;

  const eligible = getEligibleTokens(allTokens, {
    sourceToken,
    ignoreDefeated
  });

  const list = [];
  for (const token of eligible) {
    if (sourceToken && token.id === sourceToken.id) continue;
    const relation = getTokenRelation(sourceToken, token);
    if (relation === "ally" && !showAllies) continue;

    const distance = sourceToken ? tokenDistanceFeet(sourceToken, token, scene) : null;
    list.push({
      id: token.id,
      name: token.name,
      img: token.document?.texture?.src ?? token.actor?.img ?? "icons/svg/mystery-man.svg",
      distance,
      relation,
      isEnemy: relation === "enemy",
      isAlly: relation === "ally",
      isTargeted: targetedIds.has(token.id),
      tokenRef: token
    });
  }

  list.sort((a, b) => {
    const relScore = (r) => (r === "enemy" ? 0 : r === "neutral" ? 1 : 2);
    const ra = relScore(a.relation);
    const rb = relScore(b.relation);
    if (ra !== rb) return ra - rb;
    return (a.distance ?? 9999) - (b.distance ?? 9999);
  });

  return list;
}
