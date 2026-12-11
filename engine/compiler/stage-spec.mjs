/**
 * Stage Geometry Specifications (16:9 widescreen & A4 portrait).
 * Unified 144 px/in coordinate system => 1 CSS px = 0.5 pt,
 * and 1920/144 * 914400 = 12192000 EMU exact for PowerPoint 16:9.
 */

export const STAGE_SPECS = {
  '16x9': {
    format: '16x9',
    widthPx: 1920,
    heightPx: 1080,
    widthIn: 1920 / 144,
    heightIn: 1080 / 144,
    pxPerInch: 144,
    pxToPt: 0.5,
  },
  'a4-portrait': {
    format: 'a4-portrait',
    widthPx: 1191,
    heightPx: 1684,
    widthIn: 1191 / 144,
    heightIn: 1684 / 144,
    pxPerInch: 144,
    pxToPt: 0.5,
  },
};

export function resolveStageSpec(config = {}) {
  const raw =
    typeof config === 'string'
      ? config
      : config?.format || config?.stageFormat || config?.mode || '';
  const key = String(raw || '').trim().toLowerCase();
  if (key === 'a4' || key === 'a4-portrait' || key === 'a4_portrait' || key === 'sheet') {
    return STAGE_SPECS['a4-portrait'];
  }
  return STAGE_SPECS['16x9'];
}
