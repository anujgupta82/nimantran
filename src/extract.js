'use strict';
// Pulls text out of WhatsApp attachments, on this laptop only (no upload anywhere).
// Supported: PDF (with real text, not scanned images), Word .docx, plain text.
const { PDFParse } = require('pdf-parse');
const mammoth = require('mammoth');

const MAX_BYTES = 15 * 1024 * 1024;

/** media: { mimetype, data (base64), filename } -> { text, error } */
async function extractText(media) {
  const name = media.filename || 'attachment';
  const buf = Buffer.from(media.data || '', 'base64');
  if (!buf.length) return { text: '', error: 'empty file' };
  if (buf.length > MAX_BYTES) return { text: '', error: 'file larger than 15 MB' };
  const mt = String(media.mimetype || '').toLowerCase();
  try {
    if (mt.includes('pdf') || /\.pdf$/i.test(name)) {
      const parser = new PDFParse({ data: buf });
      try {
        const r = await parser.getText();
        const text = String(r.text || '').trim();
        if (text.replace(/\s|--\s*\d+ of \d+\s*--/g, '').length < 20) return { text: '', error: 'no readable text (looks like a scanned PDF)' };
        return { text };
      } finally { await parser.destroy().catch(() => {}); }
    }
    if (mt.includes('officedocument.wordprocessingml') || /\.docx$/i.test(name)) {
      const r = await mammoth.extractRawText({ buffer: buf });
      return { text: String(r.value || '').trim() };
    }
    if (mt.startsWith('text/') || /\.(txt|ics)$/i.test(name)) return { text: buf.toString('utf8').trim() };
    return { text: '', error: 'file type not supported' };
  } catch (e) {
    return { text: '', error: `could not read file (${e.message})` };
  }
}

module.exports = { extractText };
