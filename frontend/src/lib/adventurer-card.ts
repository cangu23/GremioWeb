export interface AdventurerCardParams {
  displayName: string;
  username: string;
  bio?: string;
  avatarUrl?: string;
  userId?: string;
  joinDate?: Date | string;
  rankLabel?: string;
  logoSrc?: string;
}

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1620;
const IMAGE_LOAD_TIMEOUT_MS = 8000;

function loadImage(src: string, crossOrigin?: string): Promise<HTMLImageElement | null> {
  if (!src || typeof window === 'undefined') return Promise.resolve(null);

  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), IMAGE_LOAD_TIMEOUT_MS);

    if (crossOrigin) {
      img.crossOrigin = crossOrigin;
    }

    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finish(img);
      } else {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = src;
  });
}

function createAntiqueGoldGradient(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): CanvasGradient {
  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  grad.addColorStop(0, '#7d5b24');
  grad.addColorStop(0.24, '#c8a052');
  grad.addColorStop(0.5, '#f3dca2');
  grad.addColorStop(0.76, '#b6893b');
  grad.addColorStop(1, '#6e4e1d');
  return grad;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number
) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
}

function drawParchmentBackground(ctx: CanvasRenderingContext2D) {
  // Base smoked obsidian parchment gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT);
  baseGrad.addColorStop(0, '#15111e');
  baseGrad.addColorStop(0.28, '#1c1626');
  baseGrad.addColorStop(0.68, '#0f0c17');
  baseGrad.addColorStop(1, '#08060d');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Warm sepia-gold radial illumination behind the portrait medallion
  const haloGrad = ctx.createRadialGradient(540, 445, 30, 540, 445, 520);
  haloGrad.addColorStop(0, 'rgba(212, 168, 86, 0.14)');
  haloGrad.addColorStop(0.55, 'rgba(130, 88, 42, 0.06)');
  haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = haloGrad;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle lower warmth behind the wax seal
  const sealGlow = ctx.createRadialGradient(540, 1365, 10, 540, 1365, 290);
  sealGlow.addColorStop(0, 'rgba(148, 32, 52, 0.12)');
  sealGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sealGlow;
  ctx.fillRect(0, 1050, CARD_WIDTH, 570);

  // Deterministic fine vellum grain & cross-hatch fiber texture
  ctx.save();
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 2400; i++) {
    const x = nextRand() * CARD_WIDTH;
    const y = nextRand() * CARD_HEIGHT;
    const size = 0.8 + nextRand() * 1.4;
    const isLight = nextRand() > 0.45;
    ctx.fillStyle = isLight ? 'rgba(243, 220, 162, 0.032)' : 'rgba(0, 0, 0, 0.05)';
    ctx.fillRect(x, y, size, size);
  }

  ctx.strokeStyle = 'rgba(232, 199, 122, 0.022)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 60; i++) {
    const x = nextRand() * CARD_WIDTH;
    const y = nextRand() * CARD_HEIGHT;
    const len = 30 + nextRand() * 90;
    const angle = (nextRand() - 0.5) * 0.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.stroke();
  }
  ctx.restore();

  // Subtle engraved astrolabe / compass watermark behind the portrait
  ctx.save();
  ctx.translate(540, 445);
  ctx.strokeStyle = 'rgba(218, 180, 104, 0.085)';
  ctx.lineWidth = 1.25;
  for (const r of [245, 290, 342]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const innerR = deg % 45 === 0 ? 236 : 242;
    const outerR = deg % 45 === 0 ? 298 : 254;
    ctx.beginPath();
    ctx.moveTo(Math.cos(rad) * innerR, Math.sin(rad) * innerR);
    ctx.lineTo(Math.cos(rad) * outerR, Math.sin(rad) * outerR);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(218, 180, 104, 0.12)';
  for (let k = 0; k < 4; k++) {
    const rad = (k * Math.PI) / 2;
    drawFourPointStar(ctx, Math.cos(rad) * 342, Math.sin(rad) * 342, 10, 3.5);
    ctx.fill();
  }
  ctx.restore();

  // Edge vignette
  const vignette = ctx.createRadialGradient(540, 810, 440, 540, 810, 980);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(3, 2, 6, 0.62)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
}

function drawCornerFiligree(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  sx: number,
  sy: number,
  goldGrad: CanvasGradient
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);

  // L-bracket outer flourish
  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 72);
  ctx.lineTo(0, 14);
  ctx.arcTo(0, 0, 14, 0, 14);
  ctx.lineTo(72, 0);
  ctx.stroke();

  // Inner parallel filigree scroll
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(14, 56);
  ctx.lineTo(14, 24);
  ctx.quadraticCurveTo(14, 14, 24, 14);
  ctx.lineTo(56, 14);
  ctx.stroke();

  // Concave inner arc connecting bracket tips
  ctx.strokeStyle = 'rgba(232, 199, 122, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(14, 46);
  ctx.quadraticCurveTo(36, 36, 46, 14);
  ctx.stroke();

  // Corner diamond rivet & small 4-point star
  ctx.fillStyle = goldGrad;
  drawDiamond(ctx, 14, 14, 5.5, 5.5);
  ctx.fill();

  drawFourPointStar(ctx, 32, 32, 7, 2.4);
  ctx.fill();

  ctx.restore();
}

function drawEngravedFrame(ctx: CanvasRenderingContext2D) {
  const goldGrad = createAntiqueGoldGradient(ctx, 34, 34, CARD_WIDTH - 34, CARD_HEIGHT - 34);

  // Subtle dark outer bevel
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.lineWidth = 8;
  ctx.strokeRect(34, 34, CARD_WIDTH - 68, CARD_HEIGHT - 68);

  // Main antique-gold outer frame
  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 4;
  ctx.strokeRect(34, 34, CARD_WIDTH - 68, CARD_HEIGHT - 68);

  // Inner hairline frame
  ctx.strokeStyle = 'rgba(232, 199, 122, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(50, 50, CARD_WIDTH - 100, CARD_HEIGHT - 100);

  // Subtle inner dotted accent
  ctx.save();
  ctx.setLineDash([3, 9]);
  ctx.strokeStyle = 'rgba(232, 199, 122, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(58, 58, CARD_WIDTH - 116, CARD_HEIGHT - 116);
  ctx.restore();

  // Four corner filigrees
  drawCornerFiligree(ctx, 50, 50, 1, 1, goldGrad);
  drawCornerFiligree(ctx, CARD_WIDTH - 50, 50, -1, 1, goldGrad);
  drawCornerFiligree(ctx, 50, CARD_HEIGHT - 50, 1, -1, goldGrad);
  drawCornerFiligree(ctx, CARD_WIDTH - 50, CARD_HEIGHT - 50, -1, -1, goldGrad);

  // Top & bottom central diamond clasps
  ctx.fillStyle = goldGrad;
  drawDiamond(ctx, CARD_WIDTH / 2, 50, 14, 8);
  ctx.fill();
  drawDiamond(ctx, CARD_WIDTH / 2, CARD_HEIGHT - 50, 14, 8);
  ctx.fill();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const scale = Math.max(dw / img.naturalWidth, dh / img.naturalHeight);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = (img.naturalWidth - sw) / 2;
  const sy = (img.naturalHeight - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawEngravedDivider(ctx: CanvasRenderingContext2D, y: number, halfWidth: number) {
  const cx = CARD_WIDTH / 2;
  const leftGrad = ctx.createLinearGradient(cx - halfWidth, y, cx - 24, y);
  leftGrad.addColorStop(0, 'rgba(232, 199, 122, 0)');
  leftGrad.addColorStop(1, 'rgba(232, 199, 122, 0.72)');

  const rightGrad = ctx.createLinearGradient(cx + 24, y, cx + halfWidth, y);
  rightGrad.addColorStop(0, 'rgba(232, 199, 122, 0.72)');
  rightGrad.addColorStop(1, 'rgba(232, 199, 122, 0)');

  ctx.lineWidth = 1.5;
  ctx.strokeStyle = leftGrad;
  ctx.beginPath();
  ctx.moveTo(cx - halfWidth, y);
  ctx.lineTo(cx - 26, y);
  ctx.stroke();

  ctx.strokeStyle = rightGrad;
  ctx.beginPath();
  ctx.moveTo(cx + 26, y);
  ctx.lineTo(cx + halfWidth, y);
  ctx.stroke();

  ctx.fillStyle = '#E8C77A';
  drawFourPointStar(ctx, cx, y, 10, 3.2);
  ctx.fill();
  drawDiamond(ctx, cx - 22, y, 4.5, 3);
  ctx.fill();
  drawDiamond(ctx, cx + 22, y, 4.5, 3);
  ctx.fill();
}

function drawHeader(ctx: CanvasRenderingContext2D, logoImg: HTMLImageElement | null) {
  const cx = CARD_WIDTH / 2;

  if (logoImg) {
    const maxW = 300;
    const maxH = 82;
    const scale = Math.min(maxW / logoImg.naturalWidth, maxH / logoImg.naturalHeight);
    const drawW = logoImg.naturalWidth * scale;
    const drawH = logoImg.naturalHeight * scale;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;
    ctx.drawImage(logoImg, cx - drawW / 2, 102 + (maxH - drawH) / 2, drawW, drawH);
    ctx.restore();
  } else {
    const goldGrad = createAntiqueGoldGradient(ctx, 280, 120, 800, 170);
    ctx.fillStyle = goldGrad;
    ctx.font = 'bold 42px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.fillText('✦  GREMIO ESTELAR  ✦', cx, 156);
  }

  // Spaced classic serif subtitle flanked by tapering gold rules
  const subY = 216;
  const subtitle = 'CARNET OFICIAL DE AVENTURERO';
  ctx.save();
  ctx.fillStyle = 'rgba(232, 199, 122, 0.85)';
  ctx.font = '600 18px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  const spacedText = subtitle.split('').join(' ');
  const textWidth = ctx.measureText(spacedText).width;
  ctx.fillText(spacedText, cx, subY);

  const ruleOffset = textWidth / 2 + 24;
  const maxRuleEnd = 450;
  if (ruleOffset < maxRuleEnd) {
    const leftGrad = ctx.createLinearGradient(cx - maxRuleEnd, subY - 5, cx - ruleOffset, subY - 5);
    leftGrad.addColorStop(0, 'rgba(232, 199, 122, 0)');
    leftGrad.addColorStop(1, 'rgba(232, 199, 122, 0.65)');
    ctx.strokeStyle = leftGrad;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - maxRuleEnd, subY - 5);
    ctx.lineTo(cx - ruleOffset, subY - 5);
    ctx.stroke();

    const rightGrad = ctx.createLinearGradient(cx + ruleOffset, subY - 5, cx + maxRuleEnd, subY - 5);
    rightGrad.addColorStop(0, 'rgba(232, 199, 122, 0.65)');
    rightGrad.addColorStop(1, 'rgba(232, 199, 122, 0)');
    ctx.strokeStyle = rightGrad;
    ctx.beginPath();
    ctx.moveTo(cx + ruleOffset, subY - 5);
    ctx.lineTo(cx + maxRuleEnd, subY - 5);
    ctx.stroke();

    ctx.fillStyle = '#E8C77A';
    drawDiamond(ctx, cx - ruleOffset, subY - 5, 4, 4);
    ctx.fill();
    drawDiamond(ctx, cx + ruleOffset, subY - 5, 4, 4);
    ctx.fill();
  }
  ctx.restore();
}

function drawPortraitMedallion(
  ctx: CanvasRenderingContext2D,
  avatarImg: HTMLImageElement | null,
  fallbackInitial: string
) {
  const cx = CARD_WIDTH / 2;
  const cy = 445;
  const radius = 178;
  const outerRingRadius = 204;

  // Engraved outer astrolabe ring
  ctx.save();
  ctx.strokeStyle = 'rgba(232, 199, 122, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, outerRingRadius, 0, Math.PI * 2);
  ctx.stroke();

  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const r0 = outerRingRadius - 5;
    const r1 = outerRingRadius + (deg % 45 === 0 ? 7 : 3);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#E8C77A';
  for (let k = 0; k < 4; k++) {
    const rad = (k * Math.PI) / 2;
    drawDiamond(
      ctx,
      cx + Math.cos(rad) * outerRingRadius,
      cy + Math.sin(rad) * outerRingRadius,
      6.5,
      6.5
    );
    ctx.fill();
  }
  ctx.restore();

  // Drop shadow under medallion
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#140f1e';
  ctx.fill();
  ctx.restore();

  // Avatar or grimoire monogram emblem clipped inside circle
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (avatarImg) {
    drawCoverImage(ctx, avatarImg, cx - radius, cy - radius, radius * 2, radius * 2);
  } else {
    const emblemGrad = ctx.createRadialGradient(cx, cy - 30, 15, cx, cy, radius);
    emblemGrad.addColorStop(0, '#5a1e38');
    emblemGrad.addColorStop(0.55, '#2b1536');
    emblemGrad.addColorStop(1, '#120b1d');
    ctx.fillStyle = emblemGrad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    // Subtle inner filigree ring for monogram
    ctx.strokeStyle = 'rgba(232, 199, 122, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 22, 0, Math.PI * 2);
    ctx.stroke();

    const goldGrad = createAntiqueGoldGradient(ctx, cx - 70, cy - 70, cx + 70, cy + 70);
    ctx.fillStyle = goldGrad;
    ctx.font = 'bold 148px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackInitial, cx, cy + 8);
  }

  // Subtle dark inner vignette inside portrait rim
  const innerShadow = ctx.createRadialGradient(cx, cy, radius - 28, cx, cy, radius);
  innerShadow.addColorStop(0, 'rgba(0, 0, 0, 0)');
  innerShadow.addColorStop(1, 'rgba(6, 4, 12, 0.58)');
  ctx.fillStyle = innerShadow;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.restore();

  // Triple-bezel antique-gold border
  const goldGrad = createAntiqueGoldGradient(ctx, cx - radius, cy - radius, cx + radius, cy + radius);
  ctx.strokeStyle = 'rgba(24, 18, 10, 0.9)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 244, 214, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 5, 0, Math.PI * 2);
  ctx.stroke();
}

function drawChamferedCartouche(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  width: number,
  height: number,
  label: string
) {
  const halfW = width / 2;
  const notch = 16;

  const tracePath = (inset: number) => {
    const l = cx - halfW + inset;
    const r = cx + halfW - inset;
    const t = y + inset;
    const b = y + height - inset;
    const n = Math.max(6, notch - inset);

    ctx.beginPath();
    ctx.moveTo(l + n, t);
    ctx.lineTo(r - n, t);
    ctx.lineTo(r, t + n);
    ctx.lineTo(r, b - n);
    ctx.lineTo(r - n, b);
    ctx.lineTo(l + n, b);
    ctx.lineTo(l, b - n);
    ctx.lineTo(l, t + n);
    ctx.closePath();
  };

  const velvetGrad = ctx.createLinearGradient(cx - halfW, y, cx + halfW, y + height);
  velvetGrad.addColorStop(0, 'rgba(76, 36, 110, 0.48)');
  velvetGrad.addColorStop(0.5, 'rgba(54, 24, 84, 0.62)');
  velvetGrad.addColorStop(1, 'rgba(38, 18, 62, 0.58)');

  tracePath(0);
  ctx.fillStyle = velvetGrad;
  ctx.fill();

  const goldGrad = createAntiqueGoldGradient(ctx, cx - halfW, y, cx + halfW, y + height);
  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  tracePath(5);
  ctx.strokeStyle = 'rgba(243, 220, 162, 0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.fillStyle = '#e8d5ff';
  ctx.font = 'bold 21px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`✦  ${label}  ✦`, cx, y + height / 2 + 1);
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        // Single very long word: truncate cleanly
        let trimmed = word;
        while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1);
        }
        lines.push(`${trimmed}…`);
        current = '';
      }

      if (lines.length === maxLines) {
        // Append ellipsis to last allowed line if more words remain
        let last = lines[maxLines - 1];
        if (!last.endsWith('…')) {
          while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
            last = last.slice(0, -1).trimEnd();
          }
          lines[maxLines - 1] = `${last}…`;
        }
        return lines;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  return lines;
}

function drawIdentitySection(
  ctx: CanvasRenderingContext2D,
  displayName: string,
  username: string,
  rankLabel: string,
  bio: string
): number {
  const cx = CARD_WIDTH / 2;

  // Adventurer display name (auto-scale down if long)
  ctx.save();
  let fontSize = 64;
  while (fontSize > 42) {
    ctx.font = `bold ${fontSize}px Georgia, "Times New Roman", serif`;
    if (ctx.measureText(displayName).width <= 840) break;
    fontSize -= 2;
  }
  ctx.fillStyle = '#faf4e6';
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.fillText(displayName, cx, 706);
  ctx.restore();

  // Handle
  ctx.save();
  ctx.fillStyle = '#E8C77A';
  ctx.font = '600 26px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.fillText(`@${username}`, cx, 754);
  ctx.restore();

  // Chamfered royal rank cartouche
  drawChamferedCartouche(ctx, cx, 794, 520, 62, rankLabel);

  // Adaptive oath/bio or engraved flourish divider
  const cleanBio = bio.trim();
  if (cleanBio) {
    ctx.save();
    ctx.font = 'italic 25px Georgia, "Times New Roman", serif';
    ctx.fillStyle = '#e5dac4';
    ctx.textAlign = 'center';
    const quoted = `“${cleanBio}”`;
    const lines = wrapTextLines(ctx, quoted, 760, 2);
    if (lines.length === 1) {
      ctx.fillText(lines[0], cx, 922);
      ctx.restore();
      return 982;
    }
    ctx.fillText(lines[0], cx, 908);
    ctx.fillText(lines[1], cx, 944);
    ctx.restore();
    return 995;
  }

  drawEngravedDivider(ctx, 912, 260);
  return 958;
}

function drawRegistryLedger(
  ctx: CanvasRenderingContext2D,
  topY: number,
  cardId: string,
  formattedDate: string
) {
  const x = 126;
  const w = 828;
  const h = 214;

  // Dark vellum inset panel
  ctx.save();
  ctx.fillStyle = 'rgba(8, 6, 14, 0.62)';
  ctx.fillRect(x, topY, w, h);

  ctx.strokeStyle = 'rgba(232, 199, 122, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, topY, w, h);

  // Subtle corner bracket accents on ledger
  const goldGrad = createAntiqueGoldGradient(ctx, x, topY, x + w, topY + h);
  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 2.5;
  const bLen = 18;
  const corners: [number, number, number, number][] = [
    [x, topY, 1, 1],
    [x + w, topY, -1, 1],
    [x, topY + h, 1, -1],
    [x + w, topY + h, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * bLen);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * bLen, cy);
    ctx.stroke();
  }

  // Horizontal row separators
  ctx.strokeStyle = 'rgba(232, 199, 122, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 36, topY + 72);
  ctx.lineTo(x + w - 36, topY + 72);
  ctx.moveTo(x + 36, topY + 142);
  ctx.lineTo(x + w - 36, topY + 142);
  ctx.stroke();

  const labelX = x + 42;
  const valueX = x + w - 42;
  const rowYs = [topY + 44, topY + 114, topY + 184];

  // Left labels
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(232, 199, 122, 0.68)';
  ctx.font = '600 18px Georgia, "Times New Roman", serif';
  ctx.fillText('REGISTRO', labelX, rowYs[0]);
  ctx.fillText('FECHA DE INGRESO', labelX, rowYs[1]);
  ctx.fillText('ESTADO', labelX, rowYs[2]);

  // Right values
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f7f0df';
  ctx.font = 'bold 23px "Courier New", monospace';
  ctx.fillText(cardId, valueX, rowYs[0]);

  ctx.font = '600 23px Georgia, "Times New Roman", serif';
  ctx.fillText(formattedDate, valueX, rowYs[1]);

  ctx.shadowColor = 'rgba(52, 211, 153, 0.45)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 22px Georgia, "Times New Roman", serif';
  ctx.fillText('✦  ACTIVO Y RECONOCIDO', valueX, rowYs[2]);
  ctx.restore();
}

function drawWaxSeal(ctx: CanvasRenderingContext2D) {
  const cx = CARD_WIDTH / 2;
  const cy = 1365;

  // Flanking horizontal authenticity hairlines & inscriptions
  ctx.save();
  const leftLineGrad = ctx.createLinearGradient(150, cy, cx - 108, cy);
  leftLineGrad.addColorStop(0, 'rgba(232, 199, 122, 0)');
  leftLineGrad.addColorStop(1, 'rgba(232, 199, 122, 0.45)');
  ctx.strokeStyle = leftLineGrad;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(150, cy);
  ctx.lineTo(cx - 108, cy);
  ctx.stroke();

  const rightLineGrad = ctx.createLinearGradient(cx + 108, cy, 930, cy);
  rightLineGrad.addColorStop(0, 'rgba(232, 199, 122, 0.45)');
  rightLineGrad.addColorStop(1, 'rgba(232, 199, 122, 0)');
  ctx.strokeStyle = rightLineGrad;
  ctx.beginPath();
  ctx.moveTo(cx + 108, cy);
  ctx.lineTo(930, cy);
  ctx.stroke();

  ctx.fillStyle = 'rgba(232, 199, 122, 0.55)';
  ctx.font = '600 13px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'right';
  ctx.fillText('AUTENTICIDAD', cx - 122, cy - 12);
  ctx.textAlign = 'left';
  ctx.fillText('ANALES REALES', cx + 122, cy - 12);
  ctx.restore();

  // Organic scalloped wax outline
  const traceScallopedSeal = () => {
    const steps = 120;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const theta = (i / steps) * Math.PI * 2;
      const r = 80 + 4.5 * Math.sin(14 * theta) + 2 * Math.cos(7 * theta);
      const px = cx + Math.cos(theta) * r;
      const py = cy + Math.sin(theta) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Deep embossed drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  traceScallopedSeal();
  const waxGrad = ctx.createRadialGradient(cx - 20, cy - 22, 8, cx, cy, 86);
  waxGrad.addColorStop(0, '#a32035');
  waxGrad.addColorStop(0.58, '#6f1323');
  waxGrad.addColorStop(1, '#3d0912');
  ctx.fillStyle = waxGrad;
  ctx.fill();
  ctx.restore();

  // Specular highlight along upper-left wax ridge
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 190, 190, 0.22)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 74, Math.PI * 0.95, Math.PI * 1.65);
  ctx.stroke();

  // Inner recessed wax rim
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(42, 6, 13, 0.55)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 2, 5, 0.7)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Antique-gold double stamp ring inside seal
  const goldGrad = createAntiqueGoldGradient(ctx, cx - 56, cy - 56, cx + 56, cy + 56);
  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = 'rgba(243, 220, 162, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, 50, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Central 4-point star & neatly fitted micro-typography inside seal
  ctx.fillStyle = '#f3dca2';
  drawFourPointStar(ctx, cx, cy - 2, 13, 4.5);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f3dca2';
  ctx.font = 'bold 11px Georgia, "Times New Roman", serif';
  ctx.fillText('SELLO OFICIAL', cx, cy - 24);

  ctx.font = 'bold 10px Georgia, "Times New Roman", serif';
  ctx.fillText('GREMIO ESTELAR', cx, cy + 28);
  ctx.restore();
}

function drawFooter(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.fillStyle = 'rgba(232, 199, 122, 0.72)';
  ctx.font = '600 20px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.fillText('✦   gremioestelar.com   ✦', CARD_WIDTH / 2, 1528);
  ctx.restore();
}

function renderCardToCanvas(
  canvas: HTMLCanvasElement,
  params: AdventurerCardParams,
  logoImg: HTMLImageElement | null,
  avatarImg: HTMLImageElement | null
) {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo del carnet.');
  }

  const displayName = (params.displayName || params.username || 'Aventurero').trim();
  const username = (params.username || 'aventurero').trim();
  const rankLabel = (params.rankLabel || 'INICIADO DE LAS ESTRELLAS').trim();

  const parsedDate = params.joinDate ? new Date(params.joinDate) : new Date();
  const safeDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const year = safeDate.getFullYear();
  const formattedDate = safeDate.toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const cardId = `#GE-${year}-${(params.userId || '000000').slice(-6).toUpperCase()}`;

  drawParchmentBackground(ctx);
  drawEngravedFrame(ctx);
  drawHeader(ctx, logoImg);
  drawPortraitMedallion(ctx, avatarImg, displayName.charAt(0).toUpperCase());

  const ledgerTopY = drawIdentitySection(
    ctx,
    displayName,
    username,
    rankLabel,
    params.bio || ''
  );

  drawRegistryLedger(ctx, ledgerTopY, cardId, formattedDate);
  drawWaxSeal(ctx);
  drawFooter(ctx);
}

export async function generateAdventurerCardDataUrl(
  params: AdventurerCardParams
): Promise<string> {
  const logoSrc = params.logoSrc ?? '/logo.png';
  const [logoImg, avatarImg] = await Promise.all([
    loadImage(logoSrc),
    params.avatarUrl ? loadImage(params.avatarUrl, 'anonymous') : Promise.resolve(null),
  ]);

  const canvas = document.createElement('canvas');
  renderCardToCanvas(canvas, params, logoImg, avatarImg);

  try {
    return canvas.toDataURL('image/png');
  } catch {
    // Fallback if a third-party avatar without CORS tainted the canvas
    renderCardToCanvas(canvas, params, logoImg, null);
    return canvas.toDataURL('image/png');
  }
}

export async function downloadAdventurerCard(params: AdventurerCardParams): Promise<void> {
  const dataUrl = await generateAdventurerCardDataUrl(params);
  const safeName = (params.username || 'aventurero').replace(/[^a-zA-Z0-9_-]/g, '');
  const link = document.createElement('a');
  link.download = `Carnet-GremioEstelar-${safeName || 'aventurero'}.png`;
  link.href = dataUrl;
  link.click();
}
