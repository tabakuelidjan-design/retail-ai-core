// The scripted supplier conversation shared by every synthetic-audio generator (EN + 中文, prices in USD and CNY, MOQ, lead times, Incoterm, payment, references). Invented content: no person, no real supplier.
// spoken = what the TTS says (letters spelled out); ref = reference transcript for scoring. ids: expected identifiers, spelled in `ref` as the engine may write them.
export const SCRIPT = [
  { lang: 'en', spoken: 'Hello, the model is R B 9 8 0 H B.', ref: 'Hello, the model is RB-980HB.' },
  { lang: 'en', spoken: 'The minimum order is 500 pieces, and the unit price is 3.2 dollars, F O B Shenzhen.', ref: 'The minimum order is 500 pieces, and the unit price is 3.2 dollars, FOB Shenzhen.' },
  { lang: 'en', spoken: 'For 1000 pieces the price is 2.9 dollars.', ref: 'For 1000 pieces the price is 2.9 dollars.' },
  { lang: 'en', spoken: 'Lead time is 25 days. Payment is 30 percent deposit and 70 percent before shipment.', ref: 'Lead time is 25 days. Payment is 30 percent deposit and 70 percent before shipment.' },
  { lang: 'en', spoken: 'The other model is Z F 0 2 4. Each carton has 24 pieces. The sample price is three point five dollars.', ref: 'The other model is ZF-024. Each carton has 24 pieces. The sample price is three point five dollars.' },
  { lang: 'zh', spoken: '起订量五百个，单价二十三元，交期二十天。', ref: '起订量五百个，单价二十三元，交期二十天。' },
  { lang: 'zh', spoken: '定金百分之三十，尾款发货前付清，样品三十块钱。', ref: '定金百分之三十，尾款发货前付清，样品三十块钱。' },
  { lang: 'zh', spoken: '起订量500个，单价23元，交期20天，定金30%。', ref: '起订量500个，单价23元，交期20天，定金30%。' },
];
export const IDENTIFIERS = [{ id: 'RB980HB', line: 0 }, { id: 'ZF024', line: 4 }];
