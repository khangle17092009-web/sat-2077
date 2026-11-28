import fs from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const TEMP_DIR = path.join(process.env.TEMP || 'C:/Users/DELL/AppData/Local/Temp', 'sat_inspect');
const OUT_DIR = path.resolve(process.cwd(), 'src/data');

async function extractPdfPages(pdfPath) {
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const doc = await getDocument({ data, verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    // Group items by Y coordinate (with tolerance) to preserve lines cleanly
    const rows = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      if (!str.trim()) continue;
      const y = Math.round(item.transform[5] / 2) * 2;
      const x = item.transform[4];
      let row = rows.find((r) => Math.abs(r.y - y) <= 3);
      if (!row) {
        row = { y, items: [] };
        rows.push(row);
      }
      row.items.push({ x, str });
    }
    rows.sort((a, b) => b.y - a.y);
    const pageText = rows
      .map((r) => {
        r.items.sort((a, b) => a.x - b.x);
        return r.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
      })
      .filter(Boolean)
      .join('\n');
    pages.push(pageText);
  }
  return pages;
}

async function extractVocab1300() {
  const pdfPath = path.join(TEMP_DIR, '1300_sat_vocab.pdf');
  const pages = await extractPdfPages(pdfPath);
  const fullText = pages.slice(3).join('\n'); // Skip cover, TOC, section title
  const lines = fullText.split('\n').map((l) => l.trim()).filter(Boolean);

  const entries = [];
  let current = null;

  const entryHeaderRe = /^(\d{3,4})\.\s+([a-zA-Z-]+)\s+[—–-]\s+(.+)$/;

  for (const line of lines) {
    if (
      /^(FOUNDATION|INTERMEDIATE|ADVANCED)\s+•\s+VOCABULARY LIST$/i.test(line) ||
      /^SECTION \d+/i.test(line) ||
      /^(FOUNDATION|INTERMEDIATE|ADVANCED)$/i.test(line) ||
      /^Academic & Contextual Words$/i.test(line) ||
      /^Sophisticated & Nuanced Words$/i.test(line) ||
      /^\d{1,3}$/.test(line)
    ) {
      continue;
    }

    const headerMatch = line.match(entryHeaderRe);
    if (headerMatch) {
      if (current) entries.push(current);
      const idx = parseInt(headerMatch[1], 10);
      const tier = idx <= 403 ? 'FOUNDATION' : idx <= 917 ? 'INTERMEDIATE' : 'ADVANCED';
      current = {
        id: `vocab-${String(idx).padStart(4, '0')}`,
        index: idx,
        tier,
        front: headerMatch[2].trim(),
        backMeaning: headerMatch[3].trim(),
        example: '',
        synonyms: '',
        _mode: 'meaning',
      };
      continue;
    }

    if (!current) continue;

    if (line.startsWith('Example:')) {
      current.example = line.slice('Example:'.length).trim();
      current._mode = 'example';
    } else if (line.startsWith('Synonyms:')) {
      const syn = line.slice('Synonyms:'.length).trim();
      current.synonyms = syn === '—' || syn === '-' ? '' : syn;
      current._mode = 'synonyms';
    } else {
      if (current._mode === 'meaning') {
        current.backMeaning = `${current.backMeaning} ${line}`.trim();
      } else if (current._mode === 'example') {
        current.example = `${current.example} ${line}`.trim();
      } else if (current._mode === 'synonyms') {
        current.synonyms = `${current.synonyms} ${line}`.trim();
      }
    }
  }
  if (current) entries.push(current);

  const cleaned = entries.map(({ _mode, ...rest }) => rest);
  fs.writeFileSync(path.join(OUT_DIR, 'vocab1300.json'), JSON.stringify(cleaned, null, 2));
  console.log(`Extracted vocab entries: ${cleaned.length}`);
  console.log('First:', cleaned[0]);
  console.log('403/404:', cleaned[402], cleaned[403]);
  console.log('Last:', cleaned[cleaned.length - 1]);
  return cleaned;
}

async function dumpDailySamples() {
  const dailyDir = path.join(TEMP_DIR, 'daily');
  if (!fs.existsSync(dailyDir)) return;
  const files = fs.readdirSync(dailyDir).filter((f) => f.endsWith('.pdf')).sort();
  const out = {};
  for (const f of files) {
    const pages = await extractPdfPages(path.join(dailyDir, f));
    out[f] = pages.join('\n---PAGE---\n');
  }
  fs.writeFileSync(path.join(TEMP_DIR, 'daily_dump.json'), JSON.stringify(out, null, 2));
  console.log(`Dumped ${files.length} daily PDFs to daily_dump.json`);
}

await extractVocab1300();
await dumpDailySamples();
