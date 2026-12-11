/**
 * OOXML & PDF Linter (DeckCraft V2).
 * Supports metaProfile ('blank' | 'corporate' | brand profile), per-slide native <a:tbl> and <c:chart> verification,
 * typography XML checks (<a:lnSpc>, theme1.xml custom fonts, integerFontSizes, brand zero-faux-bold),
 * strict-corporate bans (spLocks, light-slide bg blipFill, size limits),
 * and brand-ooxml-guard (SVG Content_Types, dual blip+svgBlip at exact EMU ±1000, logo safe-box collision).
 */
import fs from 'node:fs/promises';
import JSZip from 'jszip';
import { PDFDocument, PDFName } from 'pdf-lib';
import { READING_DENSITY_TIERS, resolveSlideDensityTier } from './density-rules.mjs';

const EMU_PER_INCH = 914400;
const MACHINE_PATH_RE = /(\/Users\/|\/home\/|[A-Za-z]:\\|\/Volumes\/|\/private\/var\/|\/tmp\/)/i;

function extractXmlTagText(xml, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`, 'i');
  const m = xml.match(re);
  return m ? m[1].trim() : '';
}

function toEmuRect(raw, slideWIn = 13.333333, slideHIn = 7.5, stageWPx = 1920, stageHPx = 1080) {
  if (!raw) return null;
  const src = raw.rect || raw.rectPx || raw;
  const emuPerPxX = (slideWIn * EMU_PER_INCH) / stageWPx;
  const emuPerPxY = (slideHIn * EMU_PER_INCH) / stageHPx;

  if (src.xEmu != null && src.yEmu != null) {
    return {
      id: raw.id || raw.name || 'mark',
      x: Math.round(Number(src.xEmu)),
      y: Math.round(Number(src.yEmu)),
      cx: src.cxEmu != null ? Math.round(Number(src.cxEmu)) : src.wEmu != null ? Math.round(Number(src.wEmu)) : null,
      cy: src.cyEmu != null ? Math.round(Number(src.cyEmu)) : src.hEmu != null ? Math.round(Number(src.hEmu)) : null,
    };
  }
  if (src.xIn != null && src.yIn != null) {
    return {
      id: raw.id || raw.name || 'mark',
      x: Math.round(Number(src.xIn) * EMU_PER_INCH),
      y: Math.round(Number(src.yIn) * EMU_PER_INCH),
      cx: src.wIn != null ? Math.round(Number(src.wIn) * EMU_PER_INCH) : null,
      cy: src.hIn != null ? Math.round(Number(src.hIn) * EMU_PER_INCH) : null,
    };
  }
  if (src.xPx != null && src.yPx != null) {
    return {
      id: raw.id || raw.name || 'mark',
      x: Math.round(Number(src.xPx) * emuPerPxX),
      y: Math.round(Number(src.yPx) * emuPerPxY),
      cx: src.wPx != null ? Math.round(Number(src.wPx) * emuPerPxX) : null,
      cy: src.hPx != null ? Math.round(Number(src.hPx) * emuPerPxY) : null,
    };
  }
  const xVal = src.x ?? src.left ?? null;
  const yVal = src.y ?? src.top ?? null;
  const wVal = src.cx ?? src.w ?? src.width ?? null;
  const hVal = src.cy ?? src.h ?? src.height ?? null;
  if (xVal == null || yVal == null) return null;

  const unit = String(raw.unit || src.unit || '').toLowerCase();
  if (unit === 'emu' || src.cx != null || Math.abs(Number(xVal)) >= 10000 || Math.abs(Number(yVal)) >= 10000) {
    return {
      id: raw.id || raw.name || 'mark',
      x: Math.round(Number(xVal)),
      y: Math.round(Number(yVal)),
      cx: wVal != null ? Math.round(Number(wVal)) : null,
      cy: hVal != null ? Math.round(Number(hVal)) : null,
    };
  }
  if (unit === 'in' || unit === 'inch' || unit === 'inches') {
    return {
      id: raw.id || raw.name || 'mark',
      x: Math.round(Number(xVal) * EMU_PER_INCH),
      y: Math.round(Number(yVal) * EMU_PER_INCH),
      cx: wVal != null ? Math.round(Number(wVal) * EMU_PER_INCH) : null,
      cy: hVal != null ? Math.round(Number(hVal) * EMU_PER_INCH) : null,
    };
  }
  // Default: CSS px
  return {
    id: raw.id || raw.name || 'mark',
    x: Math.round(Number(xVal) * emuPerPxX),
    y: Math.round(Number(yVal) * emuPerPxY),
    cx: wVal != null ? Math.round(Number(wVal) * emuPerPxX) : null,
    cy: hVal != null ? Math.round(Number(hVal) * emuPerPxY) : null,
  };
}

function parseAttrInt(tagAttrs, name) {
  const m = tagAttrs.match(new RegExp(`\\b${name}="(-?\\d+)"`));
  return m ? parseInt(m[1], 10) : null;
}

function parseXfrmRect(block) {
  const xfrmMatch = block.match(/<(?:a|p):xfrm\b[^>]*>[\s\S]*?<\/(?:a|p):xfrm>/);
  const scope = xfrmMatch ? xfrmMatch[0] : block;
  const offTag = scope.match(/<a:off\b([^>]*?)\/?>/);
  const extTag = scope.match(/<a:ext\b(?=[^>]*\bcx=)([^>]*?)\/?>/);
  if (!offTag || !extTag) return null;
  const x = parseAttrInt(offTag[1], 'x');
  const y = parseAttrInt(offTag[1], 'y');
  const cx = parseAttrInt(extTag[1], 'cx');
  const cy = parseAttrInt(extTag[1], 'cy');
  if (x == null || y == null || cx == null || cy == null) return null;
  return { x, y, cx, cy };
}

function parsePicBlocks(xml) {
  const pics = [];
  const re = /<p:pic\b[^>]*>[\s\S]*?<\/p:pic>/g;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[0];
    const hasBlip = /<a:blip\b/.test(block);
    const hasSvgBlip = /<asvg:svgBlip\b/.test(block);
    const descrMatch = block.match(/\bdescr="([^"]*)"/);
    const nameMatch = block.match(/<p:cNvPr\b[^>]*\bname="([^"]*)"/);
    const rect = parseXfrmRect(block);
    pics.push({
      hasBlip,
      hasSvgBlip,
      descr: descrMatch ? descrMatch[1] : '',
      name: nameMatch ? nameMatch[1] : '',
      x: rect ? rect.x : null,
      y: rect ? rect.y : null,
      cx: rect ? rect.cx : null,
      cy: rect ? rect.cy : null,
    });
  }
  return pics;
}

function parseContentBoxElements(xml) {
  const boxes = [];
  const tagRe = /<(p:sp|p:graphicFrame|p:pic)\b[^>]*>[\s\S]*?<\/\1>/g;
  let m;
  while ((m = tagRe.exec(xml))) {
    const tag = m[1];
    const block = m[0];
    const rect = parseXfrmRect(block);
    if (!rect) continue;
    const descrMatch = block.match(/\bdescr="([^"]*)"/);
    const nameMatch = block.match(/<p:cNvPr\b[^>]*\bname="([^"]*)"/);
    const isBrandPic =
      tag === 'p:pic' &&
      (/<asvg:svgBlip\b/.test(block) ||
        /brand|chrome|logo|mark/i.test(descrMatch?.[1] || '') ||
        /brand|chrome|logo|mark/i.test(nameMatch?.[1] || ''));
    boxes.push({
      tag,
      isBrandPic,
      name: nameMatch?.[1] || descrMatch?.[1] || tag,
      x: rect.x,
      y: rect.y,
      cx: rect.cx,
      cy: rect.cy,
    });
  }
  return boxes;
}

export async function lintPdf(pdfPath, opts = {}) {
  const metaProfile = opts?.metaProfile || 'blank';
  const errors = [];
  const warnings = [];
  const bytes = await fs.readFile(pdfPath);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });

  const checks = {
    Title: doc.getTitle(),
    Author: doc.getAuthor(),
    Subject: doc.getSubject(),
    Keywords: doc.getKeywords(),
    Creator: doc.getCreator(),
    Producer: doc.getProducer(),
  };

  for (const [k, v] of Object.entries(checks)) {
    if (v && MACHINE_PATH_RE.test(String(v))) {
      errors.push(`PDF metadata leak: machine path detected in ${k}="${v}"`);
    }
  }

  const brandMetadata = opts?.brandMetadata || opts?.pack?.brand?.metadata || null;
  const expectedCreator = opts?.expectedCreator || brandMetadata?.creator || brandMetadata?.author || '';

  if (metaProfile && metaProfile !== 'blank') {
    const creator = String(checks.Creator || '').trim();
    const author = String(checks.Author || '').trim();
    if (expectedCreator && creator !== expectedCreator && author !== expectedCreator) {
      errors.push(
        `PDF brand metadata profile requires Creator/Author="${expectedCreator}" (found Creator="${creator}", Author="${author}")`
      );
    }
    if (checks.Subject && String(checks.Subject).trim().length > 0) {
      errors.push(`PDF metadata leak: Subject must be empty (found "${checks.Subject}")`);
    }
    if (checks.Keywords && String(checks.Keywords).trim().length > 0) {
      errors.push(`PDF metadata leak: Keywords must be empty (found "${checks.Keywords}")`);
    }
    if (author && expectedCreator && author !== expectedCreator) {
      errors.push(`PDF metadata leak: Author must be empty or "${expectedCreator}" (found "${checks.Author}")`);
    }
  } else {
    // 'blank' profile (strict)
    for (const [k, v] of Object.entries(checks)) {
      if (v && String(v).trim().length > 0) {
        errors.push(`PDF metadata leak: ${k}="${v}"`);
      }
    }
    try {
      if (doc.catalog.has(PDFName.of('Metadata'))) {
        errors.push('PDF metadata leak: XMP /Metadata stream still present in catalog');
      }
    } catch {
      // Ignore
    }
  }

  return {
    path: pdfPath,
    bytes: bytes.length,
    pageCount: doc.getPageCount(),
    metaProfile,
    errors,
    warnings,
  };
}

export async function lintPptx(pptxPath, ir = {}, optsOrPackTokens = {}) {
  const errors = [];
  const warnings = [];
  const bytes = await fs.readFile(pptxPath);
  const zip = await JSZip.loadAsync(bytes);

  // Support both V2 opts ({ metaProfile, pack, packTokens }) and legacy V1 (packTokens directly)
  const isV2Opts =
    optsOrPackTokens &&
    (Object.prototype.hasOwnProperty.call(optsOrPackTokens, 'metaProfile') ||
      Object.prototype.hasOwnProperty.call(optsOrPackTokens, 'pack') ||
      Object.prototype.hasOwnProperty.call(optsOrPackTokens, 'packTokens'));

  const metaProfile = optsOrPackTokens?.metaProfile || ir?.metaProfile || 'blank';
  const pack = optsOrPackTokens?.pack || ir?.pack || {};
  const packTokens = isV2Opts
    ? optsOrPackTokens.packTokens || pack.tokens || ir?.packTokens || {}
    : optsOrPackTokens || ir?.packTokens || {};
  const packBrand = pack.brand || packTokens.brand || optsOrPackTokens?.brand || ir?.brand || null;
  const packId = pack.id || packTokens.id || ir?.packId || '';

  const slideWIn = ir?.slideWidthIn || 13.333333;
  const slideHIn = ir?.slideHeightIn || 7.5;
  const stageWPx = ir?.stageSpec?.widthPx || 1920;
  const stageHPx = ir?.stageSpec?.heightPx || 1080;
  const slideWEmu = Math.round(slideWIn * EMU_PER_INCH);
  const slideHEmu = Math.round(slideHIn * EMU_PER_INCH);

  const policy = ir?.pptxPolicy || packTokens.pptxPolicy || 'visual-rich';
  const maxMb = packTokens.maxPptxSizeMb || null;
  if (policy === 'strict-corporate' && maxMb && bytes.length > maxMb * 1024 * 1024) {
    errors.push(`PPTX size ${(bytes.length / 1024 / 1024).toFixed(2)} MB exceeds ${maxMb} MB limit`);
  }

  // ============================================================
  // METADATA CHECKS ('blank' | brand profile)
  // ============================================================
  if (zip.file('docProps/custom.xml')) {
    errors.push('PPTX metadata leak: docProps/custom.xml exists');
  }
  if (zip.file('docProps/thumbnail.jpeg') || zip.file('docProps/thumbnail.png')) {
    errors.push('PPTX metadata leak: thumbnail exists');
  }

  const coreXml = zip.file('docProps/core.xml')
    ? await zip.file('docProps/core.xml').async('string')
    : '';
  const appXml = zip.file('docProps/app.xml')
    ? await zip.file('docProps/app.xml').async('string')
    : '';

  if (coreXml && MACHINE_PATH_RE.test(coreXml)) {
    errors.push('PPTX metadata leak: machine path detected in docProps/core.xml');
  }
  if (appXml && MACHINE_PATH_RE.test(appXml)) {
    errors.push('PPTX metadata leak: machine path detected in docProps/app.xml');
  }

  // Check for stray XMP files in archive
  const xmpFiles = Object.keys(zip.files).filter(
    (f) => !zip.files[f].dir && (/\.xmp$/i.test(f) || /xmp/i.test(f))
  );
  if (xmpFiles.length > 0 && metaProfile === 'blank') {
    errors.push(`PPTX metadata leak: XMP part(s) present (${xmpFiles.join(', ')})`);
  }

  const expectedPptxCreator =
    optsOrPackTokens?.expectedCreator ||
    optsOrPackTokens?.brandMetadata?.creator ||
    packBrand?.metadata?.creator ||
    ir?.brandMetadata?.creator ||
    '';

  if (metaProfile && metaProfile !== 'blank') {
    const creator = extractXmlTagText(coreXml, 'dc:creator');
    if (expectedPptxCreator && creator !== expectedPptxCreator) {
      errors.push(
        `PPTX brand metadata profile requires <dc:creator>${expectedPptxCreator}</dc:creator> (found "${creator}")`
      );
    }
    const subject = extractXmlTagText(coreXml, 'dc:subject');
    const keywords = extractXmlTagText(coreXml, 'cp:keywords');
    const company = extractXmlTagText(appXml, 'Company');
    if (subject) {
      errors.push(`PPTX metadata leak: <dc:subject> must be empty (found "${subject}")`);
    }
    if (keywords) {
      errors.push(`PPTX metadata leak: <cp:keywords> must be empty (found "${keywords}")`);
    }
    if (company) {
      errors.push(`PPTX metadata leak: <Company> must be empty (found "${company}")`);
    }
  } else {
    // 'blank' profile (strict)
    if (
      coreXml &&
      /<(?:dc:creator|cp:lastModifiedBy|dc:title|dc:subject|cp:keywords|dc:description|dcterms:created|dcterms:modified|cp:revision)\b[^>]*>[^<]+</.test(
        coreXml
      )
    ) {
      errors.push('PPTX metadata leak: non-empty fields in docProps/core.xml');
    }
    if (
      appXml &&
      /<(?:Company|Manager|Application|Template|AppVersion)\b[^>]*>[^<]+</.test(appXml)
    ) {
      errors.push('PPTX metadata leak: non-empty fields in docProps/app.xml');
    }
  }

  // ============================================================
  // THEME FONT CHECK (ppt/theme/theme1.xml)
  // ============================================================
  const customBodyFont = packTokens?.bodyFont || packTokens?.fonts?.body || '';
  const customDisplayFont = packTokens?.displayFont || packTokens?.fonts?.display || '';
  const hasCustomFonts = Boolean(
    (customBodyFont && !/^(calibri|arial)$/i.test(customBodyFont.trim())) ||
      (customDisplayFont && !/^(calibri|arial)$/i.test(customDisplayFont.trim()))
  );
  if (hasCustomFonts && zip.file('ppt/theme/theme1.xml')) {
    const themeXml = await zip.file('ppt/theme/theme1.xml').async('string');
    if (/typeface="(?:Calibri|Arial)"/i.test(themeXml)) {
      errors.push(
        'ppt/theme/theme1.xml: Contains default Calibri/Arial despite custom pack typography'
      );
    }
  }

  // ============================================================
  // PER-SLIDE XML, NATIVE OBJECT & TYPOGRAPHY CHECKS
  // ============================================================
  const slideFiles = Object.keys(zip.files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

  const irSlides = Array.isArray(ir?.slides) ? ir.slides : [];
  const requireIntegerFontSizes = Boolean(packBrand?.pptx?.integerFontSizes === true);
  const minFontSizePt = packBrand?.pptx?.minFontSizePt || 9;
  const minFontSz = Math.round(minFontSizePt * 100);

  let totalTblCount = 0;
  let totalChartRefs = 0;
  const perSlide = [];
  const slideXmlMap = new Map();

  for (let idx = 0; idx < slideFiles.length; idx++) {
    const sf = slideFiles[idx];
    const xml = await zip.file(sf).async('string');
    slideXmlMap.set(sf, xml);

    const mNum = sf.match(/slide(\d+)\.xml/);
    const sIdx = mNum ? parseInt(mNum[1], 10) - 1 : idx;
    const irSlide = irSlides[sIdx] || null;

    if (/<a:spLocks\b|<p:spLocks\b/.test(xml)) {
      errors.push(`${sf}: Forbidden spLocks found`);
    }

    if (policy === 'strict-corporate' && packTokens.forbidBgBlipOnLight && !irSlide?.allowLightBackdrop) {
      const isLight = irSlide && parseInt((irSlide.bgHex || 'FFFFFF').slice(0, 2), 16) > 180;
      if (isLight && /<p:bg\b[^>]*>(?:(?!<\/p:bg>)[\s\S])*?<a:blipFill\b/.test(xml)) {
        errors.push(
          `${sf}: Forbidden <p:bg>...<a:blipFill> on light working slide in strict-corporate mode`
        );
      }
    }

    // Brand zero faux-bold (b="1") and medium-weight font guard
    if (packBrand?.pptx?.zeroFauxBold && /\bb="1"/.test(xml)) {
      errors.push(`${sf}: Forbidden faux-bold b="1" attribute in brand pack`);
    } else if (packBrand?.pptx?.noBoldFontPattern) {
      const noBoldRe = new RegExp(
        `typeface="[^"]*${packBrand.pptx.noBoldFontPattern}[^"]*"[^>]*\\bb="1"|\\bb="1"[^>]*typeface="[^"]*${packBrand.pptx.noBoldFontPattern}[^"]*"`
      );
      if (noBoldRe.test(xml)) {
        errors.push(`${sf}: Faux-bold (b="1") detected on weight-locked font`);
      }
    }

    // Integer font sizes & minimum font size when pack.brand?.pptx?.integerFontSizes === true
    if (requireIntegerFontSizes) {
      const szRe = /\bsz="(\d+)"/g;
      let szMatch;
      const badSizes = new Set();
      while ((szMatch = szRe.exec(xml))) {
        const val = parseInt(szMatch[1], 10);
        if (val % 100 !== 0) {
          badSizes.add(`non-integer sz="${val}"`);
        } else if (val < minFontSz) {
          badSizes.add(`too-small sz="${val}" (< ${minFontSz})`);
        }
      }
      if (badSizes.size > 0) {
        errors.push(`${sf}: Font size policy violation (${[...badSizes].join(', ')})`);
      }
    }

    // Multi-line text shape <a:lnSpc> check on reading density tiers
    const slideTier =
      irSlide?.densityTier ||
      irSlide?.tier ||
      resolveSlideDensityTier(
        irSlide?.topology,
        irSlide?.density,
        ir?.readingMode || packTokens?.readingMode,
        ir?.format
      );
    if (READING_DENSITY_TIERS.has(slideTier)) {
      const spRe = /<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g;
      let spMatch;
      let missingLnSpcCount = 0;
      while ((spMatch = spRe.exec(xml))) {
        const spBlock = spMatch[0];
        const txMatch = spBlock.match(/<p:txBody\b[^>]*>[\s\S]*?<\/p:txBody>/);
        if (!txMatch) continue;
        const txBody = txMatch[0];
        const paras = txBody.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) || [];
        let nonEmptyParas = 0;
        let totalTextLen = 0;
        for (const pXml of paras) {
          const tParts = [...pXml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map((tm) => tm[1]);
          const pText = tParts.join('').trim();
          if (pText.length > 0) {
            nonEmptyParas++;
            totalTextLen += pText.length;
          }
        }
        const hasLineBreak = /<a:br\b/.test(txBody);
        const isMultiLine = nonEmptyParas >= 2 || hasLineBreak || totalTextLen >= 70;
        if (isMultiLine && !/<a:lnSpc\b/.test(txBody)) {
          missingLnSpcCount++;
        }
      }
      if (missingLnSpcCount > 0) {
        errors.push(
          `${sf}: ${missingLnSpcCount} multi-line text shape(s) on "${slideTier}" slide missing <a:lnSpc>`
        );
      }
    }

    // Count actual native tables & charts on THIS slide
    const actualTables = (xml.match(/<a:tbl\b/g) || []).length;
    const actualCharts = (xml.match(/<c:chart\b/g) || []).length;
    totalTblCount += actualTables;
    totalChartRefs += actualCharts;

    const expectedTables =
      irSlide?.expectedNativeTables ??
      (irSlide?.items || []).filter((it) => it.kind === 'table').length;
    const expectedCharts =
      irSlide?.expectedNativeCharts ??
      (irSlide?.items || []).filter((it) => it.kind === 'chart').length;

    if (actualTables < expectedTables) {
      errors.push(
        `${sf}: Expected at least ${expectedTables} native <a:tbl> element(s), found ${actualTables}`
      );
    }
    if (actualCharts < expectedCharts) {
      errors.push(
        `${sf}: Expected at least ${expectedCharts} native <c:chart> element(s), found ${actualCharts}`
      );
    }

    perSlide.push({
      slide: sIdx + 1,
      file: sf,
      tier: slideTier,
      expectedTables,
      actualTables,
      expectedCharts,
      actualCharts,
    });
  }

  // Catch missing slides if IR has more slides than PPTX
  for (let i = slideFiles.length; i < irSlides.length; i++) {
    const irSlide = irSlides[i];
    const sf = `ppt/slides/slide${i + 1}.xml`;
    errors.push(`${sf}: Missing slide XML in PPTX`);
    const expT =
      irSlide?.expectedNativeTables ??
      (irSlide?.items || []).filter((it) => it.kind === 'table').length;
    const expC =
      irSlide?.expectedNativeCharts ??
      (irSlide?.items || []).filter((it) => it.kind === 'chart').length;
    if (expT > 0) {
      errors.push(`${sf}: Expected at least ${expT} native <a:tbl> element(s), found 0`);
    }
    if (expC > 0) {
      errors.push(`${sf}: Expected at least ${expC} native <c:chart> element(s), found 0`);
    }
  }

  // ============================================================
  // BRAND OOXML GUARD
  // ============================================================
  if (packBrand) {
    const ctXml = zip.file('[Content_Types].xml')
      ? await zip.file('[Content_Types].xml').async('string')
      : '';
    if (!/Extension="svg"/i.test(ctXml)) {
      errors.push(
        '[Content_Types].xml [brand-ooxml-guard]: Missing Extension="svg" content type declaration'
      );
    }

    // Load all slideLayout*.xml and slide*.xml pics
    const layoutFiles = Object.keys(zip.files)
      .filter((f) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(f))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const layoutXmlMap = new Map();
    for (const lf of layoutFiles) {
      layoutXmlMap.set(lf, await zip.file(lf).async('string'));
    }

    const allSearchSources = [
      ...[...layoutXmlMap.entries()].map(([file, xml]) => ({ file, pics: parsePicBlocks(xml) })),
      ...[...slideXmlMap.entries()].map(([file, xml]) => ({ file, pics: parsePicBlocks(xml) })),
    ];

    // Collect expected marks & safe boxes from chromeLayouts
    const expectedBrandMarks = [];
    const safeBoxesByKind = new Map();
    const globalSafeBoxes = [];

    const chromeLayouts = packBrand.chromeLayouts || packBrand.layouts || ir?.chromeLayouts || null;
    if (chromeLayouts) {
      const entries = Array.isArray(chromeLayouts)
        ? chromeLayouts.map((l, idx) => [l.kind || l.id || `layout-${idx + 1}`, l])
        : Object.entries(chromeLayouts);

      for (const [kind, layoutCfg] of entries) {
        if (!layoutCfg || typeof layoutCfg !== 'object') continue;
        const targetLayoutFile = layoutCfg.layoutFile || null;
        const marks = Array.isArray(layoutCfg.marks) ? layoutCfg.marks : [];
        for (const m of marks) {
          const rect = toEmuRect(m, slideWIn, slideHIn, stageWPx, stageHPx);
          if (rect) {
            expectedBrandMarks.push({
              ...rect,
              kind,
              layoutFile: m.layoutFile || targetLayoutFile,
            });
          }
          if (m.safeZone || m.safeZoneEmu) {
            const sz = toEmuRect(m.safeZone || m.safeZoneEmu, slideWIn, slideHIn, stageWPx, stageHPx);
            if (sz) {
              if (!safeBoxesByKind.has(kind)) safeBoxesByKind.set(kind, []);
              safeBoxesByKind.get(kind).push(sz);
            }
          }
        }
        const safeZones = Array.isArray(layoutCfg.safeZones) ? layoutCfg.safeZones : [];
        for (const z of safeZones) {
          const sz = toEmuRect(z, slideWIn, slideHIn, stageWPx, stageHPx);
          if (sz) {
            if (!safeBoxesByKind.has(kind)) safeBoxesByKind.set(kind, []);
            safeBoxesByKind.get(kind).push(sz);
          }
        }
      }
    }

    if (Array.isArray(packBrand.safeZones)) {
      for (const z of packBrand.safeZones) {
        const sz = toEmuRect(z, slideWIn, slideHIn, stageWPx, stageHPx);
        if (sz) globalSafeBoxes.push(sz);
      }
    }

    // Verify each expected mark has BOTH <a:blip> and <asvg:svgBlip> at exact EMU ±1000
    for (const mark of expectedBrandMarks) {
      const candidates = mark.layoutFile
        ? allSearchSources.filter((s) => s.file === mark.layoutFile)
        : allSearchSources;

      let matched = false;
      for (const src of candidates) {
        for (const pic of src.pics) {
          if (!pic.hasBlip || !pic.hasSvgBlip) continue;
          if (pic.x == null || pic.y == null) continue;
          const dx = Math.abs(pic.x - mark.x);
          const dy = Math.abs(pic.y - mark.y);
          const dcx = mark.cx != null && pic.cx != null ? Math.abs(pic.cx - mark.cx) : 0;
          const dcy = mark.cy != null && pic.cy != null ? Math.abs(pic.cy - mark.cy) : 0;
          if (dx <= 1000 && dy <= 1000 && dcx <= 1000 && dcy <= 1000) {
            matched = true;
            break;
          }
        }
        if (matched) break;
      }

      if (!matched) {
        errors.push(
          `[brand-ooxml-guard]: Missing brand mark "${mark.id}" (${mark.kind}) with both <a:blip> and <asvg:svgBlip> at EMU (${mark.x},${mark.y},${mark.cx ?? '?'},${mark.cy ?? '?'}) ±1000`
        );
      }
    }

    // Verify zero content shapes collide with logo EMU safe box on every slide
    for (let idx = 0; idx < slideFiles.length; idx++) {
      const sf = slideFiles[idx];
      const xml = slideXmlMap.get(sf) || '';
      const irSlide = irSlides[idx] || {};
      const slideKind =
        irSlide.slideKind ||
        (irSlide.topology === 'cover' ? 'cover' : irSlide.topology === 'closing' ? 'closing' : 'content');

      const activeBoxes = [
        ...(Array.isArray(irSlide.activeSafeZonesEmu)
          ? irSlide.activeSafeZonesEmu.map((z) => toEmuRect(z, slideWIn, slideHIn, stageWPx, stageHPx)).filter(Boolean)
          : []),
        ...(safeBoxesByKind.get(slideKind) || safeBoxesByKind.get('default') || []),
        ...globalSafeBoxes,
      ];
      if (activeBoxes.length === 0) continue;

      const contentShapes = parseContentBoxElements(xml).filter((sh) => {
        if (sh.isBrandPic) return false;
        // Skip full-slide backgrounds
        if (sh.cx >= slideWEmu - 10000 && sh.cy >= slideHEmu - 10000) return false;
        return true;
      });

      for (const safeBox of activeBoxes) {
        if (safeBox.cx == null || safeBox.cy == null) continue;
        const sl = safeBox.x;
        const st = safeBox.y;
        const sr = safeBox.x + safeBox.cx;
        const sb = safeBox.y + safeBox.cy;

        for (const sh of contentShapes) {
          const ox = Math.min(sh.x + sh.cx, sr) - Math.max(sh.x, sl);
          const oy = Math.min(sh.y + sh.cy, sb) - Math.max(sh.y, st);
          if (ox > 1000 && oy > 1000) {
            errors.push(
              `${sf} [brand-ooxml-guard]: Content shape "${sh.name}" collides with logo safe box "${safeBox.id}" (${ox}x${oy} EMU overlap)`
            );
          }
        }
      }
    }
  }

  const chartFiles = Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f));

  return {
    path: pptxPath,
    bytes: bytes.length,
    metaProfile,
    slideCount: slideFiles.length,
    nativeTables: totalTblCount,
    nativeCharts: Math.max(totalChartRefs, chartFiles.length),
    perSlide,
    errors,
    warnings,
  };
}
