/* 米与毫米的换算和显示。存储一律是米，界面一律是毫米。 */

export const SNAP_MM = 10;       // 拖动吸附
export const NUDGE_MM = 10;      // 方向键微调
export const NUDGE_BIG_MM = 100; // Shift + 方向键

export const round3 = v => Math.round(Number(v || 0) * 1000) / 1000;
export const toMm = m => Math.round(Number(m || 0) * 1000);
export const fromMm = mm => round3(Number(mm || 0) / 1000);
export const fmtMm = m => String(toMm(m));
export const fmtSize = (w, h) => `${toMm(w)} × ${toMm(h)} mm`;
export const fmtAreaOf = a => `${(Math.round(Number(a || 0) * 100) / 100).toFixed(2).replace(/\.?0+$/, '')} ㎡`;
export const fmtArea = (w, h) => fmtAreaOf(w * h);
