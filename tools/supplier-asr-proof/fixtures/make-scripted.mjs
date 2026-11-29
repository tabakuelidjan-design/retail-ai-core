// Generates fixtures/scripted-en-zh.json: a SIMULATED, hand-scripted supplier conversation (English + Mandarin, code-switching). NOT an ASR output. Segment = [startSec, text, lowConfidenceWord?]
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const S = [
  [1, 'Hello, this one is model RB-980HB.', 'RB-980HB.'],
  [6, '价格是 3.2 美元，FOB 深圳。'],
  [11, 'MOQ 500 pieces, and for 1000 pieces the price is 2.9 dollars.'],
  [18, '如果人民币的话，每个 23 元，含税。'],
  [24, '起订量 500 个，交期 20 天，定金 30%，尾款发货前付清。'],
  [32, 'Lead time is about 25 days after deposit, EXW Yiwu is also possible.'],
  [40, '参考型号是 ZF-024，嗯，ZF-041 也有。', 'ZF-041'],
  [47, 'Each carton is 24 pieces, CE and RoHS no problem.'],
  [54, '样品三十块钱，一周可以到。'],
  [60, '交期二十五天，起订量一千个。'],
  [66, 'Payment is 30% deposit and 70% against copy of the bill of lading.'],
  [74, 'Sorry, the price is three point five dollars for the black one.'],
];
const tokens = [];
for (const [t0, text, low] of S) {
  const parts = /[一-鿿]/.test(text) ? text.match(/[一-鿿，。]+|[^一-鿿，。]+/g) : text.split(/(?<=\s)/);
  let t = t0;
  for (const p of parts) { const d = 0.35 * Math.max(1, Math.ceil(p.trim().length / 3)); tokens.push({ text: p, startSec: +t.toFixed(2), endSec: +(t + d).toFixed(2), confidence: low && p.trim() === low ? 0.55 : 0.93 }); t += d; }
}
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'scripted-en-zh.json'), JSON.stringify({ SIMULATED: 'hand-scripted EN+ZH conversation, not the output of any ASR engine', tokens }, null, 1));
