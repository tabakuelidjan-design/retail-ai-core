> **ENTRÉE SYNTHÉTIQUE** (voix logicielles) — **sortie RÉELLE du moteur local ggml-base-q5_1** ; le script de référence n'a servi qu'à la notation.

# Preuve ASR fournisseur — faits à confirmer (whisper.cpp b5454 (CPU) ggml-base-q5_1 · SYNTHETIC-en-zh-conversation · -l auto)

Source : {"engine":"whisper.cpp b5454 (CPU)","model":"ggml-base-q5_1","input":"SYNTHETIC audio (software voices, no person recorded)","language":"auto"} · 11 segments · langues : en, zh

> Aucune traduction : le texte chinois est conservé tel que transcrit.
> Aucun fait n'est confirmé : tout est « à confirmer » par le propriétaire.
> Extraction du chinois : motifs limités (chiffres arabes, 起订量, 定金, 交期...). Les nombres écrits en lettres chinoises ne sont PAS lus.

## Prix
- **quote.unitPrice** = `3.2` — **À CONFIRMER** — dit : « $3.2 » — [00:05–00:13] « The minimum order is 500 pieces, and the unit price is $3.2, FOB Shenzhen. »
- **quote.unitPrice** = `2.9` — **À CONFIRMER** — dit : « $2.9 » — [00:13–00:19] « For 1000 pieces the price is $2.9. »
- **quote.samplePrice@sample** = `3.5` — **À CONFIRMER** — dit : « $3.5 » — [00:34–00:38] « The sample price is $3.5. »
- **quote.unitPrice** = `23` — **À CONFIRMER** — dit : « 23 yuan » — [00:38–00:43] « 7.25 per egg, +23 yuan, +720天. »
- **quote.unitPrice** = `30` — **À CONFIRMER** — dit : « 30块钱 » — [00:43–00:48] « 定境 30%付款, 发霍前付清洋品 30块钱. »

## Devise
- **quote.currency** = `USD` — **À CONFIRMER** — dit : « $3.2 » — [00:05–00:13] « The minimum order is 500 pieces, and the unit price is $3.2, FOB Shenzhen. » — ⚠ CURRENCY_FROM_SYMBOL
- **quote.currency** = `CNY` — **À CONFIRMER** — dit : « 23 yuan » — [00:38–00:43] « 7.25 per egg, +23 yuan, +720天. » — ⚠ MULTIPLE_CURRENCIES

## MOQ
- **quote.moq** = `500` — **À CONFIRMER** — dit : « minimum order is 500 pieces » — [00:05–00:13] « The minimum order is 500 pieces, and the unit price is $3.2, FOB Shenzhen. »

## Modèle / référence
- **identifier.model** = `RB980HB` — **À CONFIRMER** — dit : « RB980HB » — [00:00–00:05] « Hello, the model is RB980HB. » — ⚠ IDENTIFIER_VERIFY_ON_LABEL

## Délai
- **quote.leadTime** = `{"min":"25","max":"25","unit":"days"}` — **À CONFIRMER** — dit : « Lead time is 25 days » — [00:19–00:22] « Lead time is 25 days. »

## Incoterm / port
- **quote.incoterm** = `FOB` — **À CONFIRMER** — dit : « FOB » — [00:05–00:13] « The minimum order is 500 pieces, and the unit price is $3.2, FOB Shenzhen. »
- **quote.port** = `Shenzhen` — **À CONFIRMER** — dit : « Shenzhen » — [00:05–00:13] « The minimum order is 500 pieces, and the unit price is $3.2, FOB Shenzhen. »

## Paiement
- **payment.depositPct** = `30` — **À CONFIRMER** — dit : « 30% deposit » — [00:22–00:28] « Payment is 30% deposit and 70% before shipment. »
- **payment.balancePct** = `70` — **À CONFIRMER** — dit : « 70% before shipment » — [00:22–00:28] « Payment is 30% deposit and 70% before shipment. »
- **payment.balanceDue** = `before shipment` — **À CONFIRMER** — dit : « before shipment » — [00:22–00:28] « Payment is 30% deposit and 70% before shipment. »

## Incertitudes
- **NUMBER_NOT_FILED** [00:28]  « The other model is ZF024. » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **NUMBER_NOT_FILED** [00:31]  « Each carton has 24 pieces. » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **NUMBER_NOT_FILED** [00:48]  « 7.25 per egg, +23 yuan, +720天定境 30% » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **DIVERGING_VALUES** [00:05] quote.currency|product — Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement.
- **DIVERGING_VALUES** [00:05] quote.unitPrice|product — Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement.

## Non rangé (dit mais non lu par une rubrique)
- Hello
- the model is
- The
- and the unit price is
- For 1000 pieces the price is
- Payment is
- and
- The other model is ZF024
- Each carton has 24 pieces
- The sample price is
- 7.25 per egg
- +720天
- 定境 30%付款
- 发霍前付清洋品
- 7.25 per egg
- +23 yuan
- +720天定境 30%
