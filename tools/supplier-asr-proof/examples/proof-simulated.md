> **SIMULÉ : transcription de test écrite à la main, ce n'est pas la sortie d'un moteur.**

# Preuve ASR fournisseur — faits à confirmer (SIMULÉ — aucun vrai moteur, aucun vrai fournisseur)

Source : {"provider":"fake","model":"fixture","simulated":true} · 6 segments · langues : en, zh

> Aucune traduction : le texte chinois est conservé tel que transcrit.
> Aucun fait n'est confirmé : tout est « à confirmer » par le propriétaire.
> Extraction du chinois : motifs limités (chiffres arabes, 起订量, 定金, 交期...). Les nombres écrits en lettres chinoises ne sont PAS lus.

## Prix
- **quote.unitPrice** = `3.5` — **À CONFIRMER** — dit : « 3.5 dollars » — [00:31–00:36] « Actually the price is 3.5 dollars for the one thousand. »

## Devise
- **quote.currency** = `USD` — **À CONFIRMER** — dit : « 3.5 dollars » — [00:31–00:36] « Actually the price is 3.5 dollars for the one thousand. »

## MOQ
- **quote.moq** = `500` — **À CONFIRMER** — dit : « 起订量500个 » — [00:12–00:17] « 起订量500个，交期20天，定金30%，尾款发货前付清。 »

## Modèle / référence
- **identifier.model** = `RB-980HB` — **À CONFIRMER** — dit : « RB-980HB » — [00:02–00:05] « Hello, the model is RB-980HB. » — ⚠ ASR_LOW_CONFIDENCE, IDENTIFIER_VERIFY_ON_LABEL

## Délai
- **quote.leadTime** = `{"min":"20","max":"20","unit":"days"}` — **À CONFIRMER** — dit : « 交期20天 » — [00:12–00:17] « 起订量500个，交期20天，定金30%，尾款发货前付清。 »

## Incoterm / port
- **quote.incoterm** = `FOB` — **À CONFIRMER** — dit : « FOB » — [00:06–00:15] « MOQ is five hundred pieces, unit price three point two dollars FOB Shenzhen. »
- **quote.port** = `Shenzhen` — **À CONFIRMER** — dit : « Shenzhen » — [00:06–00:15] « MOQ is five hundred pieces, unit price three point two dollars FOB Shenzhen. »

## Paiement
- **payment.depositPct** = `30` — **À CONFIRMER** — dit : « 定金30% » — [00:12–00:17] « 起订量500个，交期20天，定金30%，尾款发货前付清。 »
- **payment.balanceDue** = `before shipment` — **À CONFIRMER** — dit : « 尾款发货前 » — [00:12–00:17] « 起订量500个，交期20天，定金30%，尾款发货前付清。 »
- **payment.balancePct** = `70` — **À CONFIRMER** — dit : « 尾款 » — [00:12–00:17] « 起订量500个，交期20天，定金30%，尾款发货前付清。 » — ⚠ DERIVED

## Certification
- **docClaim.CE** = `CLAIMED` — **À CONFIRMER** — dit : « CE » — [00:25–00:31] « Twenty four pieces per carton, CE and RoHS no problem. » — ⚠ SUPPLIER_STATEMENT
- **docClaim.ROHS** = `CLAIMED` — **À CONFIRMER** — dit : « RoHS » — [00:25–00:31] « Twenty four pieces per carton, CE and RoHS no problem. » — ⚠ SUPPLIER_STATEMENT

## Emballage
- **carton.qty** = `24` — **À CONFIRMER** — dit : « 24 pieces per carton » — [00:25–00:31] « Twenty four pieces per carton, CE and RoHS no problem. »

## Incertitudes
- **SPOKEN_DECIMAL_UNREADABLE** [00:06]  « MOQ is five hundred pieces, unit price three point two dollars FOB Shenzhen. » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **NUMBER_NOT_FILED** [00:19]  « 如果一千个，单价三块五。 » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **SPOKEN_DECIMAL_UNREADABLE** [00:31]  « Actually the price is 3.5 dollars for the one thousand. » — Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter.
- **ASR_LOW_CONFIDENCE** [00:02] identifier.model — Confiance ASR minimale 0.55 sur « RB-980HB ».

## Non rangé (dit mais non lu par une rubrique)
- Hello
- the model is
- MOQ is five hundred pieces
- unit price three point two dollars
- 付清
- 如果一千个
- 单价三块五
- Twenty four pieces per carton
- and
- no problem
- Actually the price is
- for the one thousand
