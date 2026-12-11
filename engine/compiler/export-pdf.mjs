/**
 * Vector PDF Exporter + Metadata Scrubber / Profile Handler (pdf-lib).
 * Supports both 16:9 and A4 portrait stage specs via resolveStageSpec().
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { resolveStageSpec } from './stage-spec.mjs';

export async function scrubPdfBuffer(pdfBytes, opts = {}) {
  const { metaProfile = 'blank', brandMetadata = null, createdIso = null, modifiedIso = null } = opts;
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setProducer('');
  doc.setCreator('');

  // Remove Title, Author, Subject, Keywords, Creator, Producer, CreationDate, ModDate, and XMP Metadata stream
  const infoDict = doc.getInfoDict();
  for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate']) {
    try {
      infoDict.delete(PDFName.of(key));
    } catch {
      // Ignore missing keys
    }
  }
  try {
    doc.catalog.delete(PDFName.of('Metadata'));
  } catch {
    // Ignore if absent
  }

  const brandAuthor = brandMetadata?.creator || brandMetadata?.author || '';
  if (metaProfile && metaProfile !== 'blank' && brandAuthor) {
    doc.setAuthor(brandAuthor);
    doc.setCreator(brandAuthor);
    if (createdIso) {
      const d = new Date(createdIso);
      if (!Number.isNaN(d.getTime())) doc.setCreationDate(d);
    }
    if (modifiedIso) {
      const d = new Date(modifiedIso);
      if (!Number.isNaN(d.getTime())) doc.setModificationDate(d);
    }
  }

  return Buffer.from(await doc.save({ useObjectStreams: true }));
}

export async function exportPdf(page, outPdfPath, opts = {}) {
  const {
    scrub = true,
    metaProfile = 'blank',
    brandMetadata = null,
    createdIso = null,
    modifiedIso = null,
  } = opts;
  const spec = opts.stageSpec || resolveStageSpec(opts.config || opts.assembled?.config || opts);
  const scale = 96 / (spec.pxPerInch || 144);

  await page.evaluate(({ widthPx, widthIn, heightIn }) => {
    const existing = document.getElementById('dc-pdf-stage-override');
    if (existing) existing.remove();
    const style = document.createElement('style');
    style.id = 'dc-pdf-stage-override';
    style.textContent = `
      @page { size: ${widthIn}in ${heightIn}in; margin: 0; }
      @media print {
        html, body, .dc-deck { width: ${widthPx}px !important; margin: 0 !important; padding: 0 !important; }
        .dc-slide:last-of-type { page-break-after: auto !important; break-after: auto !important; }
      }
    `;
    document.head.appendChild(style);
  }, { widthPx: spec.widthPx, widthIn: spec.widthIn, heightIn: spec.heightIn });

  let rawPdf;
  try {
    rawPdf = await page.pdf({
      width: `${spec.widthIn}in`,
      height: `${spec.heightIn}in`,
      scale,
      printBackground: true,
      preferCSSPageSize: false,
      margin: { top: '0px', right: '0px', bottom: '0px', left: '0px' },
    });
  } finally {
    await page.evaluate(() => {
      document.getElementById('dc-pdf-stage-override')?.remove();
    }).catch(() => {});
  }
  const finalBuf = scrub
    ? await scrubPdfBuffer(rawPdf, { metaProfile, brandMetadata, createdIso, modifiedIso })
    : Buffer.from(rawPdf);
  await fs.mkdir(path.dirname(outPdfPath), { recursive: true });
  await fs.writeFile(outPdfPath, finalBuf);
  return {
    outPdfPath,
    bytes: finalBuf.length,
    scrubbed: scrub,
    metaProfile: scrub ? metaProfile : 'raw',
    stageSpec: spec,
  };
}
