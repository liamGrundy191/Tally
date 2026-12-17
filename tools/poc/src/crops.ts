// `pnpm crops <scan> [out folder]`: cuts each page of a scan (PDF, JPEG or PNG) into its slips, as an
// upload does (D71), straightens each slip, saves what is not a Tally slip (D76), and saves the slip as stored, the straightened ticket
// and every field crop to scan-output/<scan name>/, so a person can check them.
// Free: no AI calls. The scan-output/ folder is not committed.
import { TEMPLATE_V1 } from '@tally/shared';
import { prepareTicket, splitSlips } from '@tally/shared/imaging';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { scanPages } from './pages.ts';

const path = process.argv[2];
if (!path) {
  console.error('Usage: pnpm crops <scan: .pdf, .jpg or .png> [output folder]');
  process.exit(1);
}
const outRoot = process.argv[3] ?? join('scan-output', basename(path, extname(path)));
const pages = await scanPages(path);
for (const [i, page] of pages.entries()) {
  const { images, check, other, inkMm2 } = await splitSlips(page);
  const ink = inkMm2 === null ? '' : ` (ink beside the slips: ${Math.round(inkMm2)} mm²)`;
  console.log(
    images.length && other
      ? `Page ${i + 1}: ${images.length} slip(s) and something else: an upload refuses this page (D77)${ink}`
      : `Page ${i + 1}: ${images.length} slip(s)${other ? ', something not a Tally slip, to type in' : ''}${ink}`,
  );
  if (other) {
    mkdirSync(join(outRoot, `page-${i + 1}`), { recursive: true });
    writeFileSync(join(outRoot, `page-${i + 1}`, 'to-type-in.jpg'), other);
  }
  for (const [s, slip] of images.entries()) {
    const prepared = await prepareTicket(slip, TEMPLATE_V1, { markers: !check });
    const dir = join(outRoot, `page-${i + 1}`, `slip-${s + 1}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'stored.jpg'), slip);
    writeFileSync(join(dir, 'ticket.jpg'), prepared.ticket.data);
    for (const [field, crop] of Object.entries(prepared.crops ?? {})) {
      writeFileSync(join(dir, `${field}.jpg`), crop.data);
    }
    const flags = prepared.flags.map((f) => f.code).join(', ') || 'none';
    console.log(
      `  slip ${s + 1}: markers ${prepared.markersFound ? 'found' : 'NOT found'}, flags: ${flags} → ${dir}`,
    );
  }
}
