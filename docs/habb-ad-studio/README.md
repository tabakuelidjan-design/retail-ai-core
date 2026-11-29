# HABB ad studio (MVP) — procédure

1. Photo produit : PNG sur fond uni clair (ex. `HABB_coque_*_fond_blanc_4K.png`). Les PNG à fond damier, à halo ou les photos sur table chargée sont refusés (voir `docs/architecture/creative-final/real-habb-product-matrix.md`).
2. Copier `brief-coque-mila.json`, changer image, textes, `formats` (FEED_4_5 / STORY_9_16 / SQUARE), `palette` (CREME / NAVY). Prix et promesses : à vérifier dans Shopify avant.
3. `node scripts/habb-ad-studio.mjs --brief <brief.json> --out <dossier hors Git>` → crée `v1`, `v2`… (jamais d'écrasement) + `manifest.json`.
4. Regarder les PNG. Si OK : `node scripts/habb-ad-studio.mjs --approve <dossier>/vN` (écrit APPROVED.txt). Retravailler = modifier le brief et relancer : la version approuvée reste intacte.
5. Publier à la main (Instagram/TikTok) : aucune publication automatique.

Garanties : pixels produit inchangés (aucun relight, aucune régénération), police réelle (Playfair/Montserrat), contraste vérifié, glyphes manquants et texte qui déborde = refus. Seul gate écarté et tracé : COLOR_* (comparaison photo-réaliste produit/plan, sans objet sur un fond uni).
