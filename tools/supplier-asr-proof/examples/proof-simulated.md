> **SIMULÉ : transcription de test écrite à la main, ce n'est pas la sortie d'un moteur.**

# Preuve ASR fournisseur — faits à confirmer (SIMULÉ — aucun vrai moteur, aucun vrai fournisseur)

Source : {"provider":"fake","model":"fixture","simulated":true} · 12 segments · langues : en, zh

> Aucune traduction : le texte chinois est conservé tel que transcrit.
> Aucun fait n'est confirmé : tout est « à confirmer » par le propriétaire.
> Extraction du chinois : motifs limités (chiffres arabes, 起订量, 定金, 交期...). Les nombres écrits en lettres chinoises ne sont PAS lus.

## Prix
- **quote.unitPrice** = `3.2` — **À CONFIRMER** — dit : « 3.2 美元 » — [00:06–00:07] « 价格是 3.2 美元，FOB 深圳。 »
- **quote.unitPrice** = `2.9` — **À CONFIRMER** — dit : « 2.9 dollars » — [00:11–00:17] « MOQ 500 pieces, and for 1000 pieces the price is 2.9 dollars. »
- **quote.unitPrice** = `23` — **À CONFIRMER** — dit : « 23 元 » — [00:18–00:20] « 如果人民币的话，每个 23 元，含税。 »

## Devise
- **quote.currency** = `USD` — **À CONFIRMER** — dit : « 3.2 美元 » — [00:06–00:07] « 价格是 3.2 美元，FOB 深圳。 »
- **quote.currency** = `USD` — **À CONFIRMER** — dit : « 2.9 dollars » — [00:11–00:17] « MOQ 500 pieces, and for 1000 pieces the price is 2.9 dollars. »
- **quote.currency** = `CNY` — **À CONFIRMER** — dit : « 23 元 » — [00:18–00:20] « 如果人民币的话，每个 23 元，含税。 »

## MOQ
- **quote.moq** = `500` — **À CONFIRMER** — dit : « MOQ 500 pieces » — [00:11–00:17] « MOQ 500 pieces, and for 1000 pieces the price is 2.9 dollars. »
- **quote.moq** = `500` — **À CONFIRMER** — dit : « 起订量 500 个 » — [00:24–00:27] « 起订量 500 个，交期 20 天，定金 30%，尾款发货前付清。 »

## Modèle / référence
- **identifier.model** = `RB-980HB` — **À CONFIRMER** — dit : « RB-980HB » — [00:01–00:04] « Hello, this one is model RB-980HB. » — ⚠ ASR_LOW_CONFIDENCE, IDENTIFIER_VERIFY_ON_LABEL
- **identifier.model** = `ZF-024` — **À CONFIRMER** — dit : « ZF-024 » — [00:40–00:42] « 参考型号是 ZF-024，嗯，ZF-041 也有。 » — ⚠ ASR_LOW_CONFIDENCE, IDENTIFIER_VERIFY_ON_LABEL

## Délai
- **quote.leadTime** = `{"min":"20","max":"20","unit":"days"}` — **À CONFIRMER** — dit : « 交期 20 天 » — [00:24–00:27] « 起订量 500 个，交期 20 天，定金 30%，尾款发货前付清。 »
- **quote.leadTime** = `{"min":"25","max":"25","unit":"days"}` — **À CONFIRMER** — dit : « Lead time is about 25 days » — [00:32–00:40] « Lead time is about 25 days after deposit, EXW Yiwu is also possible. »

## Incoterm / port
- **quote.incoterm** = `FOB` — **À CONFIRMER** — dit : « FOB » — [00:06–00:07] « 价格是 3.2 美元，FOB 深圳。 »
- **quote.port** = `Shenzhen` — **À CONFIRMER** — dit : « 深圳 » — [00:06–00:07] « 价格是 3.2 美元，FOB 深圳。 »
- **quote.incoterm** = `EXW` — **À CONFIRMER** — dit : « EXW » — [00:32–00:40] « Lead time is about 25 days after deposit, EXW Yiwu is also possible. »
- **quote.port** = `Yiwu` — **À CONFIRMER** — dit : « Yiwu » — [00:32–00:40] « Lead time is about 25 days after deposit, EXW Yiwu is also possible. »

## Paiement
- **payment.depositPct** = `30` — **À CONFIRMER** — dit : « 定金 30% » — [00:24–00:27] « 起订量 500 个，交期 20 天，定金 30%，尾款发货前付清。 »
- **payment.balanceDue** = `before shipment` — **À CONFIRMER** — dit : « 尾款发货前 » — [00:24–00:27] « 起订量 500 个，交期 20 天，定金 30%，尾款发货前付清。 »
- **payment.balancePct** = `70` — **À CONFIRMER** — dit : « 尾款 » — [00:24–00:27] « 起订量 500 个，交期 20 天，定金 30%，尾款发货前付清。 » — ⚠ DERIVED
- **payment.depositPct** = `30` — **À CONFIRMER** — dit : « 30% deposit » — [01:06–01:14] « Payment is 30% deposit and 70% against copy of the bill of lading. »

## Certification
- **docClaim.CE** = `CLAIMED` — **À CONFIRMER** — dit : « CE » — [00:47–00:52] « Each carton is 24 pieces, CE and RoHS no problem. » — ⚠ SUPPLIER_STATEMENT
- **docClaim.ROHS** = `CLAIMED` — **À CONFIRMER** — dit : « RoHS » — [00:47–00:52] « Each carton is 24 pieces, CE and RoHS no problem. » — ⚠ SUPPLIER_STATEMENT

## Incertitudes
- **SPOKEN_DECIMAL_UNREADABLE** [00:11]  « MOQ 500 pieces, and for 1000 pieces the price is 2.9 dollars. » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **NUMBER_NOT_FILED** [00:54]  « 样品三十块钱，一周可以到。 » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **NUMBER_NOT_FILED** [01:00]  « 交期二十五天，起订量一千个。 » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **SPOKEN_DECIMAL_UNREADABLE** [01:14]  « Sorry, the price is three point five dollars for the black one. » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **DIVERGING_VALUES** [00:01] identifier.model|product — Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement.
- **DIVERGING_VALUES** [00:06] quote.currency|product — Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement.
- **DIVERGING_VALUES** [00:06] quote.unitPrice|product — Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement.
- **DIVERGING_VALUES** [00:06] quote.incoterm|product — Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement.
- **DIVERGING_VALUES** [00:06] quote.port|product — Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement.
- **DIVERGING_VALUES** [00:24] quote.leadTime|product — Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement.
- **ASR_LOW_CONFIDENCE** [00:01] identifier.model — Confiance ASR minimale 0.55 sur « RB-980HB ».
- **ASR_LOW_CONFIDENCE** [00:40] identifier.model — Confiance ASR minimale 0.55 sur « ZF-024 ».

## Non rangé (dit mais non lu par une rubrique)
- Hello
- this one is model
- 价格是
- and for 1000 pieces the price is
- 如果人民币的话
- 每个
- 含税
- 付清
- after deposit
- is also possible
- 参考型号是
- ZF-041 也有
- Each carton is 24 pieces
- and
- no problem
- 样品三十块钱
- 一周可以到
- 交期二十五天
- 起订量一千个
- Payment is
- and 70% against copy of the bill of lading
- Sorry
- the price is three point five dollars for the black one
