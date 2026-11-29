// Draws the link-preview image (og-image.png, 1200×630) that sites like
// Google, Discord, iMessage and LinkedIn show when someone shares
// usepartwise.com. It matches the home page: the beige page, a faint score
// behind, the logo and "Partwise" over "Label · Split · Export".
//
//   node scripts/make-social-image.mjs
//
// Writes "Most Recent Partwise Files/public/og-image.png". Uses the editor's
// @napi-rs/canvas, and Georgia / Segoe UI from Windows as stand-ins for the
// site's Libre Baskerville / DM Sans (run it on Windows, or change FONTS).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const site = path.join(root, 'Most Recent Partwise Files');
const { createCanvas, loadImage, GlobalFonts } = createRequire(path.join(root, 'web', 'package.json'))('@napi-rs/canvas');

const FONTS = {
  serif: 'C:/Windows/Fonts/georgia.ttf',
  sans: 'C:/Windows/Fonts/segoeuib.ttf',
};
GlobalFonts.registerFromPath(FONTS.serif, 'Title Serif');
GlobalFonts.registerFromPath(FONTS.sans, 'Title Sans');

const W = 1200, H = 630;
const PAGE = '#efede6', FRAME = '#171917', NAVY = '#14385f', MUTED = '#747b75';
// A public-domain score, so the image needs no credit line.
const SCORE = 'symphony-no-5--beethoven.webp';

const c = createCanvas(W, H);
const g = c.getContext('2d');
g.fillStyle = PAGE;
g.fillRect(0, 0, W, H);

// The faint score, tilted like on the home page, cleared behind the title.
const score = await loadImage(path.join(site, 'public', 'score-backdrop', SCORE));
const sw = W * 1.05, sh = (sw * score.height) / score.width;
g.save();
g.globalAlpha = 0.16;
g.translate(W / 2, 30 + sh / 2);
g.rotate((-2 * Math.PI) / 180);
g.drawImage(score, -sw / 2, -sh / 2, sw, sh);
g.restore();
const clear = g.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 470);
clear.addColorStop(0, PAGE);
clear.addColorStop(0.55, PAGE);
clear.addColorStop(1, PAGE + '00');
g.fillStyle = clear;
g.fillRect(0, 0, W, H);

// The sign-in pages' dark frame.
g.lineWidth = 16;
g.strokeStyle = FRAME;
g.strokeRect(8, 8, W - 16, H - 16);

// Logo, title, steps, address.
const logo = await loadImage(path.join(site, 'public', 'partwise-logo.png'));
g.drawImage(logo, W / 2 - 56, 120, 112, 112);

g.textAlign = 'center';
g.fillStyle = NAVY;
g.font = '128px "Title Serif"';
g.fillText('Partwise', W / 2, 372);

g.font = '36px "Title Sans"';
const words = ['Label', 'Split', 'Export'];
const dot = '  ·  ';
const widths = words.map((w) => g.measureText(w).width);
const dotW = g.measureText(dot).width;
let x = W / 2 - (widths.reduce((a, b) => a + b, 0) + dotW * 2) / 2;
g.textAlign = 'left';
words.forEach((word, i) => {
  g.fillStyle = NAVY;
  g.fillText(word, x, 448);
  x += widths[i];
  if (i < words.length - 1) {
    g.fillStyle = MUTED;
    g.fillText(dot, x, 448);
    x += dotW;
  }
});

g.textAlign = 'center';
g.fillStyle = MUTED;
g.font = '24px "Title Sans"';
g.fillText('usepartwise.com', W / 2, 560);

const out = path.join(site, 'public', 'og-image.png');
fs.writeFileSync(out, c.toBuffer('image/png'));
console.log(`${path.relative(root, out)}  ${Math.round(fs.statSync(out).size / 1024)} KB`);
