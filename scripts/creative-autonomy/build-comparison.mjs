// Old announcement versus new announcement(s), with and without the title (offline, no network, no cost).
// usage: node scripts/creative-autonomy/build-comparison.mjs <out.html> <facts.json|-> "<label>|<without_title.png>|<with_title.png>|<headline>|<note>" [more columns...]
// The page shows each column without the title, then with it, the VERIFIED facts, and two empty manual verdict boxes: the success decision is the owner's, on the images obtained.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';

const [out, factsFile, ...cols] = process.argv.slice(2); if (!out || !factsFile || !cols.length) throw new Error('usage: build-comparison.mjs <out.html> <facts.json|-> "<label>|<without_title.png>|<with_title.png>|<headline>|<note>" ...');
const dir = dirname(out); const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const facts = factsFile === '-' ? null : JSON.parse(readFileSync(factsFile, 'utf8'));
const html = cols.map((spec, i) => {
  const [label, without, withT, headline, note] = spec.split('|'); const sub = join(dir, `col${i + 1}`); mkdirSync(sub, { recursive: true });
  copyFileSync(without, join(sub, 'sans-titre.png')); copyFileSync(withT, join(sub, 'avec-titre.png'));
  return `<div class="col"><h3>${esc(label)}</h3><figure><img src="col${i + 1}/sans-titre.png" alt="${esc(label)}, sans titre"><figcaption>Sans titre</figcaption></figure>
<figure><img src="col${i + 1}/avec-titre.png" alt="${esc(label)}, avec titre"><figcaption>Avec titre : « ${esc(headline)} »</figcaption></figure>${note ? `<p class="s">${esc(note)}</p>` : ''}</div>`;
}).join('');
mkdirSync(dir, { recursive: true });
writeFileSync(out, `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ancienne et nouvelle annonce</title>
<style>:root{--bg:#f7f6f3;--ink:#1b2430;--mut:#5d6672;--line:#d9d6cf;--card:#fff}@media (prefers-color-scheme:dark){:root{--bg:#12161c;--ink:#eceff3;--mut:#a3acb8;--line:#2c3440;--card:#1a2029}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,Segoe UI,Arial,sans-serif}main{max-width:1500px;margin:0 auto;padding:24px 16px 64px}h1{font-size:1.4rem;margin:0 0 4px}h3{margin:0 0 8px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}.col{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px}figure{margin:0 0 12px}img{max-width:100%;height:auto;border:1px solid var(--line);display:block}
figcaption,.s,.muted{font-size:.9rem;color:var(--mut)}section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:16px 0}.box{border:1px dashed var(--line);border-radius:8px;padding:12px;min-height:80px}</style></head><body><main>
<h1>Ancienne et nouvelle annonce</h1><p class="muted">Même produit (Remax FC-02 bleue), même photo. Sans titre d'abord : l'idée et la hiérarchie ; puis avec le titre : la promesse est-elle étayée ?</p>
<div class="grid">${html}</div>
${facts ? `<section><h3>Faits vérifiés (Shopify, lecture seule)</h3><p>${(facts.verified ?? []).map(esc).join(' · ')}</p><p class="muted">${esc(facts.note ?? '')}</p></section>` : ''}
<section><h3>Décision (manuelle)</h3><div class="grid"><div class="box"><b>Impact visuel</b><p class="muted">Le propriétaire juge les images obtenues.</p></div><div class="box"><b>Décision de publication</b><p class="muted">Séparée. Rien n'est publié sans elle.</p></div></div></section>
</main></body></html>`);
console.log(JSON.stringify({ out, columns: cols.length }));
