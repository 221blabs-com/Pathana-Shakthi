import type { Flashcard, TeachingKit } from '../data/teachingKit';

const escapeHtml = (text: string) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const FONTS = "'Noto Sans','Noto Sans Telugu','Noto Sans Devanagari',system-ui,sans-serif";

/** The deck as landscape pages (print or save as PDF). */
export function deckHtml(kit: TeachingKit): string {
  const pages = kit.slides
    .map((s) => {
      const body = s.kind === 'quiz'
        ? `<ol type="A">${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ol>`
        : s.kind === 'title'
          ? s.bullets.map((b) => `<p class="sub">${escapeHtml(b)}</p>`).join('')
          : s.kind === 'text'
            ? s.bullets.map((b) => `<p>${escapeHtml(b)}</p>`).join('')
            : `<ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`;
      return `<section class="${s.kind}"><h1>${escapeHtml(s.title)}</h1>${body}</section>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(kit.title)} slides</title><style>
@page{size:A4 landscape;margin:12mm}body{font-family:${FONTS};color:#1c1917;margin:0}
section{box-sizing:border-box;height:180mm;border:3px solid #fdba74;border-radius:18px;padding:16mm;break-after:page;display:flex;flex-direction:column;justify-content:center}
h1{font-size:30px;line-height:1.35;color:#9a3412;margin:0 0 8mm}li,p{font-size:24px;line-height:1.7;margin:0 0 3mm}
section.title{text-align:center}section.title h1{font-size:44px}.sub{color:#57534e}
</style></head><body>${pages}</body></html>`;
}

/** Cut-out cards, eight to a page: the front beside its back, fold down the middle. */
export function flashcardsHtml(title: string, cards: Flashcard[]): string {
  const rows = cards
    .map((c) => `<div class="card"><div class="side">${escapeHtml(c.front)}</div><div class="side back">${escapeHtml(c.back)}</div></div>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)} flashcards</title><style>
@page{size:A4;margin:10mm}body{font-family:${FONTS};color:#1c1917;margin:0}
h1{font-size:14px;margin:0 0 4mm}.card{display:grid;grid-template-columns:1fr 1fr;border:2px dashed #a8a29e;height:62mm;break-inside:avoid;margin-bottom:2mm}
.side{display:flex;align-items:center;justify-content:center;text-align:center;padding:5mm;font-size:20px;line-height:1.6;font-weight:800;overflow:hidden}
.back{border-left:1px dotted #a8a29e;font-weight:500;font-size:17px}
</style></head><body><h1>${escapeHtml(title)} · cut along the dashed lines and fold each card down the middle</h1>${rows}</body></html>`;
}

/** A real .pptx the teacher can edit in PowerPoint or Google Slides. */
export async function downloadPptx(kit: TeachingKit): Promise<void> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = kit.title;
  // Nirmala UI carries Telugu and Devanagari on Windows; others fall back on their own.
  const fontFace = kit.language === 'English' ? 'Calibri' : 'Nirmala UI';
  for (const s of kit.slides) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFBF5' };
    const title = s.kind === 'title';
    slide.addText(s.title, { x: 0.6, y: title ? 2.2 : 0.3, w: 12.1, h: title ? 1.6 : 1.1, fontSize: title ? 44 : 30, bold: true, color: '9A3412', fontFace, align: title ? 'center' : 'left', fit: 'shrink' });
    if (title) {
      slide.addText(s.bullets.join('\n'), { x: 0.6, y: 4, w: 12.1, h: 0.8, fontSize: 20, color: '57534E', fontFace, align: 'center' });
    } else {
      slide.addText(
        s.bullets.map((b) => ({
          text: b,
          options: s.kind === 'text' ? { breakLine: true } : { bullet: s.kind === 'quiz' ? { type: 'number' as const, numberType: 'alphaUcPeriod' as const } : true, breakLine: true },
        })),
        { x: 0.6, y: 1.6, w: 12.1, h: 5.4, fontSize: s.kind === 'text' ? 28 : 24, color: '1C1917', fontFace, valign: 'top', lineSpacingMultiple: 1.3, fit: 'shrink' }
      );
    }
    const note = [s.note, s.answer ? `Answer: ${s.answer}` : ''].filter(Boolean).join('\n');
    if (note) slide.addNotes(note);
  }
  await pptx.writeFile({ fileName: `${kit.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'lesson'}.pptx` });
}
