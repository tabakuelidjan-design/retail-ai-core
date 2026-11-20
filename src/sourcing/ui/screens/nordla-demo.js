// Demonstration values for the Core home. Shown ONLY when the home is opened with ?demo=1; every panel carries a « DÉMO » tag.
// These are example figures from the client mockup, not Core data. Nothing here is read from the server.
import { esc } from '../dom.js';

export const DEMO_TAG = '<span class="nx-h-demo-tag">DÉMO</span>';
export const DEMO_BANNER = '<p class="nx-h-demo-banner">Affichage de démonstration : valeurs d’exemple, non réelles.</p>';

const MODEL_COLOURS = ['#18534C', '#31566A', '#AA7A3C', '#F27618', '#989B9D'];

const bars = (values, colour) => `<div class="nx-h-mini" aria-hidden="true">${values.map((v) => `<span style="height:${v}%;background:${colour}"></span>`).join('')}</div>`;

function kpiDemo(title, value, delta, sub, colour, heights) {
  return `<div class="nx-h-panel nx-h-kpi-card nx-h-demo-card"><div class="nx-h-demo-head"><span class="nx-h-kpi-t">${esc(title)}</span>${DEMO_TAG}</div><b class="nx-h-kpi-v">${esc(value)}</b><small><span class="nx-h-delta">${esc(delta)}</span> ${esc(sub)}</small>${bars(heights, colour)}</div>`;
}

/** Left column in demo mode: the three indicators of the mockup. */
export function demoLeft() {
  return kpiDemo('Tâches en cours', '12', '+3', 'vs période précédente', '#D8B36F', [22, 28, 35, 42, 50, 62, 90])
    + kpiDemo('Actions validées', '28', '+12 %', 'vs période précédente', '#6EADA2', [18, 24, 30, 40, 52, 68, 84])
    + kpiDemo('Temps moyen', '2 min', '−40 %', 'vs période précédente', '#D9C29F', [80, 70, 60, 50, 40, 35, 28]);
}

/** Right column in demo mode: AI spend bars, the model ring with its legend, and the demo activity. */
export function demoRight() {
  const models = [['GPT-5', 42], ['Claude', 28], ['Gemini', 18], ['Qwen', 8], ['Autres', 4]];
  let acc = 0;
  const C = 2 * Math.PI * 40;
  const arcs = models.map(([, p], i) => {
    const len = (p / 100) * C;
    const seg = `<circle cx="50" cy="50" r="40" fill="none" stroke="${MODEL_COLOURS[i]}" stroke-width="16" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}" transform="rotate(-90 50 50)"/>`;
    acc += len;
    return seg;
  }).join('');
  const legend = models.map(([n, p], i) => `<li><span class="nx-h-dot" style="background:${MODEL_COLOURS[i]}"></span><span>${esc(n)}</span><b>${p} %</b></li>`).join('');
  const acts = [['China Sourcing', 'Analyse de fournisseurs en cours', 'Il y a 2 min'], ['Finance', 'Rapprochement bancaire terminé', 'Il y a 15 min'], ['Stock & Achats', 'Réception de stock enregistrée', 'Il y a 32 min'], ['Ventes & CRM', 'Nouveau contact qualifié', 'Il y a 1 h']]
    .map(([m, t, when]) => `<li><div><b>${esc(m)}</b><span>${esc(t)}</span></div><em class="nx-h-state">${esc(when)}</em></li>`).join('');
  return `<div class="nx-h-panel nx-h-demo-card"><div class="nx-h-demo-head"><span class="nx-h-kpi-t">Dépenses IA (ce mois)</span>${DEMO_TAG}</div><b class="nx-h-kpi-v">€ 24,50</b><small><span class="nx-h-delta">−18 %</span> vs période précédente</small>${bars([30, 34, 40, 46, 52, 60, 70, 82, 95], '#D8B36F')}</div>`
    + `<div class="nx-h-panel nx-h-demo-card"><div class="nx-h-demo-head"><span class="nx-h-kpi-t">Utilisation des modèles</span>${DEMO_TAG}</div><div class="nx-h-donut-wrap"><svg viewBox="0 0 100 100" class="nx-h-donut" aria-hidden="true">${arcs}</svg><div class="nx-h-donut-c"><b>128K</b><span>tokens</span></div></div><ul class="nx-h-legend">${legend}</ul></div>`
    + `<section class="nx-h-panel nx-h-activity nx-h-demo-card"><div class="nx-h-demo-head"><h2>Activité récente</h2>${DEMO_TAG}</div><ul class="nx-h-acts">${acts}</ul></section>`;
}
