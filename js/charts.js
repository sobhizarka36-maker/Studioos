// StudioOS — pure canvas charts (bar / line / donut), DPR aware.
function cssVar(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}
function setup(canvas, height) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 600;
  const h = height || canvas.clientHeight || 240;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}
const PALETTE = ['#6c5ce7', '#00b894', '#fdcb6e', '#e17055', '#0984e3', '#e84393', '#00cec9', '#f39c12'];
function fmtVal(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return (v / 1e3).toFixed(1) + 'k';
  return String(Math.round(v * 100) / 100);
}

export function barChart(canvas, { labels = [], values = [], color, height } = {}) {
  if (!canvas) return;
  const { ctx, w, h } = setup(canvas, height);
  const text = cssVar('--text', '#222'), muted = cssVar('--muted', '#888');
  const accent = color || cssVar('--accent', PALETTE[0]);
  const padL = 44, padR = 10, padT = 14, padB = 28;
  const cw = w - padL - padR, ch = h - padT - padB;
  const max = Math.max(1, ...values.map(v => Math.abs(v)));
  ctx.font = '11px system-ui, sans-serif';
  // gridlines
  for (let i = 0; i <= 4; i++) {
    const y = padT + ch - (ch * i / 4);
    ctx.strokeStyle = cssVar('--border', 'rgba(128,128,128,.25)');
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + cw, y); ctx.stroke();
    ctx.fillStyle = muted; ctx.textAlign = 'end';
    ctx.fillText(fmtVal(max * i / 4), padL - 6, y + 4);
  }
  const n = Math.max(1, values.length);
  const slot = cw / n, bw = Math.min(48, slot * 0.62);
  values.forEach((v, i) => {
    const bh = Math.max(v === 0 ? 0 : 2, Math.abs(v) / max * ch);
    const x = padL + slot * i + (slot - bw) / 2;
    const y = padT + ch - bh;
    ctx.fillStyle = Array.isArray(color) ? color[i % color.length] : accent;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, [4, 4, 0, 0]); else ctx.rect(x, y, bw, bh);
    ctx.fill();
    ctx.fillStyle = text; ctx.textAlign = 'center';
    if (v !== 0) ctx.fillText(fmtVal(v), x + bw / 2, y - 4);
    ctx.fillStyle = muted;
    ctx.fillText(String(labels[i] ?? ''), x + bw / 2, padT + ch + 18);
  });
  if (!values.length) { ctx.fillStyle = muted; ctx.textAlign = 'center'; ctx.fillText('—', w / 2, h / 2); }
}

export function lineChart(canvas, { labels = [], values = [], color, height } = {}) {
  if (!canvas) return;
  const { ctx, w, h } = setup(canvas, height);
  const text = cssVar('--text', '#222'), muted = cssVar('--muted', '#888');
  const accent = color || cssVar('--accent', PALETTE[0]);
  const padL = 44, padR = 14, padT = 16, padB = 28;
  const cw = w - padL - padR, ch = h - padT - padB;
  const max = Math.max(1, ...values), min = Math.min(0, ...values);
  const range = (max - min) || 1;
  ctx.font = '11px system-ui, sans-serif';
  for (let i = 0; i <= 4; i++) {
    const val = min + range * i / 4;
    const y = padT + ch - (val - min) / range * ch;
    ctx.strokeStyle = cssVar('--border', 'rgba(128,128,128,.25)');
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + cw, y); ctx.stroke();
    ctx.fillStyle = muted; ctx.textAlign = 'end'; ctx.fillText(fmtVal(val), padL - 6, y + 4);
  }
  if (!values.length) { ctx.fillStyle = muted; ctx.textAlign = 'center'; ctx.fillText('—', w / 2, h / 2); return; }
  const step = values.length > 1 ? cw / (values.length - 1) : 0;
  const pts = values.map((v, i) => [padL + (values.length > 1 ? step * i : cw / 2), padT + ch - (v - min) / range * ch]);
  // area
  ctx.beginPath();
  pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.lineTo(pts[pts.length - 1][0], padT + ch); ctx.lineTo(pts[0][0], padT + ch); ctx.closePath();
  ctx.globalAlpha = 0.15; ctx.fillStyle = accent; ctx.fill(); ctx.globalAlpha = 1;
  ctx.beginPath();
  pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.strokeStyle = accent; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
  pts.forEach(([x, y], i) => {
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
    ctx.fillStyle = text; ctx.textAlign = 'center'; ctx.fillText(fmtVal(values[i]), x, y - 9);
    ctx.fillStyle = muted; ctx.fillText(String(labels[i] ?? ''), x, padT + ch + 18);
  });
}

export function donutChart(canvas, { labels = [], values = [], colors, height } = {}) {
  if (!canvas) return;
  const { ctx, w, h } = setup(canvas, height);
  const text = cssVar('--text', '#222'), muted = cssVar('--muted', '#888');
  const cols = colors && colors.length ? colors : PALETTE;
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  const cx = Math.min(w * 0.38, h / 2 + 20), cy = h / 2;
  const r = Math.min(cx, cy) - 14, inner = r * 0.58;
  ctx.font = '12px system-ui, sans-serif';
  if (!total) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = cssVar('--border', '#ccc'); ctx.lineWidth = r - inner; ctx.stroke();
    ctx.fillStyle = muted; ctx.textAlign = 'center'; ctx.fillText('—', cx, cy + 4);
  } else {
    let a = -Math.PI / 2;
    values.forEach((v, i) => {
      if (v <= 0) return;
      const sweep = v / total * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, (r + inner) / 2, a, a + sweep);
      ctx.strokeStyle = cols[i % cols.length];
      ctx.lineWidth = r - inner;
      ctx.stroke();
      a += sweep;
    });
    ctx.fillStyle = text; ctx.textAlign = 'center';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(fmtVal(total), cx, cy + 6);
    ctx.font = '12px system-ui, sans-serif';
  }
  // legend
  const lx = cx + r + 24;
  let ly = Math.max(20, cy - labels.length * 11);
  labels.forEach((lab, i) => {
    ctx.fillStyle = cols[i % cols.length];
    ctx.fillRect(lx, ly - 9, 12, 12);
    ctx.fillStyle = text; ctx.textAlign = 'start';
    const pct = total ? Math.round(values[i] / total * 100) : 0;
    ctx.fillText(`${lab} — ${fmtVal(values[i] || 0)} (${pct}%)`, lx + 18, ly + 2);
    ly += 22;
  });
}
