import { COLORS, MODULE_ID } from "./constants.mjs";
import { getGridMetrics, getTokenCenter } from "./geometry.mjs";

const HIGHLIGHT_LAYER_ID = `${MODULE_ID}-preview`;
const CONTAINER_NAME = `${MODULE_ID}-overlay`;

/**
 * PixiJS v8-first (Foundry v14) drawing helpers with v7 fallback.
 */
function isPixiV8(g) {
  return typeof g.stroke === "function" && typeof g.fill === "function";
}

function drawCircle(g, x, y, radius, { fillColor, fillAlpha = 0, strokeWidth = 0, strokeColor = 0xffffff, strokeAlpha = 1 } = {}) {
  if (isPixiV8(g)) {
    g.circle(x, y, radius);
    if (fillAlpha > 0 && fillColor != null) g.fill({ color: fillColor, alpha: fillAlpha });
    if (strokeWidth > 0) g.stroke({ width: strokeWidth, color: strokeColor, alpha: strokeAlpha });
  } else {
    if (strokeWidth > 0) g.lineStyle(strokeWidth, strokeColor, strokeAlpha);
    if (fillAlpha > 0 && fillColor != null) g.beginFill(fillColor, fillAlpha);
    g.drawCircle(x, y, radius);
    if (fillAlpha > 0 && fillColor != null) g.endFill();
  }
}

function drawRoundRect(g, x, y, w, h, r, { fillColor, fillAlpha = 0, strokeWidth = 0, strokeColor = 0xffffff, strokeAlpha = 1 } = {}) {
  if (isPixiV8(g)) {
    g.roundRect(x, y, w, h, r);
    if (fillAlpha > 0 && fillColor != null) g.fill({ color: fillColor, alpha: fillAlpha });
    if (strokeWidth > 0) g.stroke({ width: strokeWidth, color: strokeColor, alpha: strokeAlpha });
  } else {
    if (strokeWidth > 0) g.lineStyle(strokeWidth, strokeColor, strokeAlpha);
    if (fillAlpha > 0 && fillColor != null) g.beginFill(fillColor, fillAlpha);
    g.drawRoundedRect(x, y, w, h, r);
    if (fillAlpha > 0 && fillColor != null) g.endFill();
  }
}

function drawDashedLine(g, x1, y1, x2, y2, { width = 3, color = 0x38bdf8, alpha = 0.9, dash = 12, gap = 7 } = {}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len <= 0) return;

  const ux = dx / len;
  const uy = dy / len;
  let pos = 0;

  while (pos < len) {
    const segEnd = Math.min(pos + dash, len);
    g.moveTo(x1 + ux * pos, y1 + uy * pos);
    g.lineTo(x1 + ux * segEnd, y1 + uy * segEnd);
    pos += dash + gap;
  }

  if (isPixiV8(g)) {
    g.stroke({ width, color, alpha, cap: "round" });
  } else {
    g.lineStyle(width, color, alpha);
  }
}

function drawArrowHead(g, x1, y1, x2, y2, { size = 12, color = 0x38bdf8, alpha = 0.95 } = {}) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  // Pull arrowhead slightly back from token center so it stays visible outside badge
  const tipX = x2 - Math.cos(angle) * 20;
  const tipY = y2 - Math.sin(angle) * 20;
  const leftX = tipX - size * Math.cos(angle - Math.PI / 6);
  const leftY = tipY - size * Math.sin(angle - Math.PI / 6);
  const rightX = tipX - size * Math.cos(angle + Math.PI / 6);
  const rightY = tipY - size * Math.sin(angle + Math.PI / 6);

  if (isPixiV8(g)) {
    g.poly([tipX, tipY, leftX, leftY, rightX, rightY]).fill({ color, alpha });
  } else {
    g.lineStyle(0);
    g.beginFill(color, alpha);
    g.drawPolygon([tipX, tipY, leftX, leftY, rightX, rightY]);
    g.endFill();
  }
}

function createBadge(text, x, y, { bgColor = 0x0f172a, borderColor = 0x38bdf8, textColor = "#f8fafc", fontSize = 13 } = {}) {
  const container = new PIXI.Container();
  container.position.set(x, y);

  let label;
  try {
    label = new PIXI.Text({
      text: String(text),
      style: {
        fontFamily: "Signika, sans-serif",
        fontSize,
        fontWeight: "bold",
        fill: textColor,
        align: "center"
      }
    });
  } catch {
    label = new PIXI.Text(String(text), {
      fontFamily: "Signika, sans-serif",
      fontSize,
      fontWeight: "bold",
      fill: textColor,
      align: "center"
    });
  }
  label.anchor.set(0.5, 0.5);

  const padX = 8;
  const padY = 4;
  const w = Math.max(24, Math.ceil(label.width + padX * 2));
  const h = Math.max(20, Math.ceil(label.height + padY * 2));

  const bg = new PIXI.Graphics();
  drawRoundRect(bg, -w / 2, -h / 2, w, h, 6, {
    fillColor: bgColor,
    fillAlpha: 0.9,
    strokeWidth: 1.5,
    strokeColor: borderColor,
    strokeAlpha: 0.95
  });

  container.addChild(bg, label);
  return container;
}

class CanvasOverlayManager {
  #container = null;

  #ensureLayer() {
    if (!canvas?.ready) return null;

    if (canvas.interface?.grid?.addHighlightLayer) {
      if (!canvas.interface.grid.highlightLayers?.[HIGHLIGHT_LAYER_ID]) {
        canvas.interface.grid.addHighlightLayer(HIGHLIGHT_LAYER_ID);
      }
    }

    const parent = canvas.controls ?? canvas.interface;
    if (!parent) return null;

    if (!this.#container || this.#container.destroyed || this.#container.parent !== parent) {
      const existing = parent.children?.find((c) => c.name === CONTAINER_NAME);
      if (existing) existing.destroy({ children: true });
      this.#container = new PIXI.Container();
      this.#container.name = CONTAINER_NAME;
      this.#container.eventMode = "none";
      parent.addChild(this.#container);
    }

    return this.#container;
  }

  clear() {
    try {
      canvas?.interface?.grid?.clearHighlightLayer?.(HIGHLIGHT_LAYER_ID);
    } catch {
      // Ignore during teardown
    }

    if (this.#container && !this.#container.destroyed) {
      const removed = this.#container.removeChildren();
      for (const child of removed) {
        child.destroy?.({ children: true });
      }
    }
  }

  destroy() {
    this.clear();
    if (this.#container && !this.#container.destroyed) {
      this.#container.destroy({ children: true });
    }
    this.#container = null;
  }

  /**
   * Render either a Splash, Chain, or Area preview directly onto the canvas.
   */
  renderPreview(preview, sourceToken = null) {
    this.clear();
    if (!preview || !canvas?.ready) return;

    const layer = this.#ensureLayer();
    if (!layer) return;

    if (preview.mode === "splash") {
      this.#renderSplash(layer, preview);
    } else if (preview.mode === "chain") {
      this.#renderChain(layer, preview, sourceToken);
    } else if (preview.mode === "area") {
      this.#renderArea(layer, preview);
    }
  }

  #renderSplash(layer, preview) {
    const grid = canvas.interface?.grid;
    const g = new PIXI.Graphics();
    layer.addChild(g);

    // Highlight grid squares in splash zone
    if (grid?.highlightPosition) {
      for (const sq of preview.highlightSquares ?? []) {
        grid.highlightPosition(HIGHLIGHT_LAYER_ID, {
          x: sq.x,
          y: sq.y,
          color: sq.isPrimary ? COLORS.PRIMARY_TARGET : COLORS.SPLASH_ZONE,
          alpha: sq.isPrimary ? 0.35 : 0.22,
          border: COLORS.SPLASH_ZONE,
          borderAlpha: 0.7
        });
      }
    }

    const { size, distance } = getGridMetrics();

    // Draw outer ring around each primary target
    for (const primary of preview.primaries ?? []) {
      const c = getTokenCenter(primary);
      const tokenRadiusPx = ((primary.document?.width ?? 1) * size) / 2;
      const splashPx = tokenRadiusPx + (preview.radiusFeet / distance) * size;
      drawCircle(g, c.x, c.y, splashPx, {
        strokeWidth: 2.5,
        strokeColor: COLORS.SPLASH_ZONE,
        strokeAlpha: 0.9
      });
      drawCircle(g, c.x, c.y, tokenRadiusPx + 4, {
        strokeWidth: 3,
        strokeColor: COLORS.PRIMARY_TARGET,
        strokeAlpha: 0.95
      });

      const badge = createBadge(
        game.i18n.localize("PF2E_COMBAT_EASE.UI.SplashPrimary"),
        c.x,
        c.y - tokenRadiusPx - 14,
        { borderColor: COLORS.PRIMARY_TARGET, bgColor: 0x450a0a }
      );
      layer.addChild(badge);
    }

    // Highlight each secondary token hit by splash
    for (const hit of preview.splashHits ?? []) {
      const t = hit.token;
      const c = getTokenCenter(t);
      const tokenRadiusPx = ((t.document?.width ?? 1) * size) / 2;
      const isAlly = hit.relation === "ally";
      const color = isAlly ? COLORS.SPLASH_HIT_ALLY : COLORS.SPLASH_HIT_ENEMY;

      drawCircle(g, c.x, c.y, tokenRadiusPx + 5, {
        fillColor: color,
        fillAlpha: 0.14,
        strokeWidth: 3,
        strokeColor: color,
        strokeAlpha: 0.95
      });

      const text = isAlly
        ? `⚠ ${game.i18n.localize("PF2E_COMBAT_EASE.UI.SplashHit")}`
        : game.i18n.localize("PF2E_COMBAT_EASE.UI.SplashHit");
      const badge = createBadge(text, c.x, c.y - tokenRadiusPx - 14, {
        borderColor: color,
        bgColor: isAlly ? 0x4c0519 : 0x431407
      });
      layer.addChild(badge);
    }
  }

  #renderChain(layer, preview, sourceToken) {
    const g = new PIXI.Graphics();
    layer.addChild(g);

    const { size, distance } = getGridMetrics();
    const hopRadiusPx = (preview.hopRadiusFeet / distance) * size;

    // Draw edges between hops
    for (const edge of preview.edges ?? []) {
      const fromC = getTokenCenter(edge.from);
      const toC = getTokenCenter(edge.to);

      if (edge.isInitial) {
        drawDashedLine(g, fromC.x, fromC.y, toC.x, toC.y, {
          width: 2.5,
          color: COLORS.CHAIN_ARC_GLOW,
          alpha: 0.65,
          dash: 10,
          gap: 8
        });
      } else {
        // Glow + crisp lightning arc line
        if (isPixiV8(g)) {
          g.moveTo(fromC.x, fromC.y).lineTo(toC.x, toC.y).stroke({
            width: 7,
            color: COLORS.CHAIN_ARC_GLOW,
            alpha: 0.25,
            cap: "round"
          });
          g.moveTo(fromC.x, fromC.y).lineTo(toC.x, toC.y).stroke({
            width: 3,
            color: COLORS.CHAIN_ARC,
            alpha: 0.95,
            cap: "round"
          });
        } else {
          g.lineStyle(7, COLORS.CHAIN_ARC_GLOW, 0.25);
          g.moveTo(fromC.x, fromC.y);
          g.lineTo(toC.x, toC.y);
          g.lineStyle(3, COLORS.CHAIN_ARC, 0.95);
          g.moveTo(fromC.x, fromC.y);
          g.lineTo(toC.x, toC.y);
        }
        drawArrowHead(g, fromC.x, fromC.y, toC.x, toC.y, {
          size: 13,
          color: COLORS.CHAIN_ARC_GLOW,
          alpha: 0.95
        });

        const midX = (fromC.x + toC.x) / 2;
        const midY = (fromC.y + toC.y) / 2;
        const distBadge = createBadge(`${edge.distance} ${game.i18n.localize("PF2E_COMBAT_EASE.UI.FeetShort")}`, midX, midY, {
          bgColor: 0x0c4a6e,
          borderColor: COLORS.CHAIN_ARC,
          fontSize: 11
        });
        layer.addChild(distBadge);
      }
    }

    // Highlight chain nodes with #1, #2, #3 badges
    for (const node of preview.chain ?? []) {
      const t = node.token;
      const c = getTokenCenter(t);
      const tokenRadiusPx = ((t.document?.width ?? 1) * size) / 2;

      drawCircle(g, c.x, c.y, tokenRadiusPx + 5, {
        fillColor: COLORS.CHAIN_ARC,
        fillAlpha: 0.14,
        strokeWidth: 3,
        strokeColor: COLORS.CHAIN_ARC,
        strokeAlpha: 0.95
      });

      const badge = createBadge(`#${node.index}`, c.x, c.y - tokenRadiusPx - 14, {
        bgColor: 0x082f49,
        borderColor: COLORS.CHAIN_ARC_GLOW,
        fontSize: 13
      });
      layer.addChild(badge);
    }

    // Draw 30ft bounce radius around the tail of the chain and highlight branching candidates
    const tail = preview.chain?.[preview.chain.length - 1]?.token ?? sourceToken;
    if (tail && (preview.tailCandidates?.length > 0 || preview.chain?.length > 0)) {
      const tailC = getTokenCenter(tail);
      const tailRadiusPx = ((tail.document?.width ?? 1) * size) / 2;
      drawCircle(g, tailC.x, tailC.y, tailRadiusPx + hopRadiusPx, {
        strokeWidth: 1.5,
        strokeColor: COLORS.CHAIN_HOP_RING,
        strokeAlpha: 0.45
      });

      for (const cand of preview.tailCandidates ?? []) {
        const cc = getTokenCenter(cand.token);
        const cr = ((cand.token.document?.width ?? 1) * size) / 2;
        drawDashedLine(g, tailC.x, tailC.y, cc.x, cc.y, {
          width: 2,
          color: COLORS.CHAIN_CANDIDATE,
          alpha: 0.6,
          dash: 6,
          gap: 6
        });
        drawCircle(g, cc.x, cc.y, cr + 3, {
          strokeWidth: 2,
          strokeColor: COLORS.CHAIN_CANDIDATE,
          strokeAlpha: 0.75
        });
      }
    }
  }

  #renderArea(layer, preview) {
    const grid = canvas.interface?.grid;
    const g = new PIXI.Graphics();
    layer.addChild(g);

    if (grid?.highlightPosition) {
      for (const sq of preview.highlightSquares ?? []) {
        grid.highlightPosition(HIGHLIGHT_LAYER_ID, {
          x: sq.x,
          y: sq.y,
          color: COLORS.AREA_FILL,
          alpha: 0.22,
          border: COLORS.AREA_FILL,
          borderAlpha: 0.65
        });
      }
    }

    const { size } = getGridMetrics();
    for (const item of preview.allAffected ?? []) {
      const c = getTokenCenter(item.token);
      const r = ((item.token.document?.width ?? 1) * size) / 2;
      const isAlly = item.relation === "ally";
      const color = isAlly ? COLORS.SPLASH_HIT_ALLY : COLORS.AREA_FILL;
      drawCircle(g, c.x, c.y, r + 4, {
        strokeWidth: 2.5,
        strokeColor: color,
        strokeAlpha: 0.9
      });
    }
  }
}

export const canvasOverlay = new CanvasOverlayManager();
