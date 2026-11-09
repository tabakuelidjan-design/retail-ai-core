import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chooseVerifiedProductImages, fetchVerifiedProductImage, MEDIA_ERROR } from '../src/creative-autonomy/product-media.js';
import { createMediaConfirmations } from '../src/creative-autonomy/media-confirmations.js';

// A product whose variants have no linked image and whose files carry no colour (the Remax case) — general: nothing here is Remax-specific.
const PID = 'gid://shopify/Product/1001'; const BLUE = 'gid://shopify/ProductVariant/2001'; const BLACK = 'gid://shopify/ProductVariant/2002';
const CDN = 'https://cdn.shopify.com/s/files/1/0001/files/';
const img = (n, file, w = 1000, h = 1000) => ({ id: `gid://shopify/MediaImage/${n}`, alt: '', image: { url: `${CDN}${file}?v=1`, width: w, height: h, altText: '' } });
const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false } });
const read = (variantId = BLUE, title = 'Bleu', files = [img(11, 'item_a.jpg'), img(12, 'item_b.jpg')]) => ({
  product: { id: PID, title: 'Batterie externe 20 000 mAh – 45W', status: 'ACTIVE', hasOnlyDefaultVariant: false, variants: page([{ id: BLUE, title: 'Bleu' }, { id: BLACK, title: 'Noir' }]), media: page([{}, ...files]) },
  productVariant: { id: variantId, title, product: { id: PID }, selectedOptions: [{ name: 'Couleur', value: title }], media: page([]) },
});
const conf = (media = 11, sha = 'a'.repeat(64), variant = BLUE) => ({ product_id: PID, variant_id: variant, media_id: `gid://shopify/MediaImage/${media}`, sha256: sha, confirmed_by: 'OWNER', confirmed_at: '2026-11-09T10:00:00.000Z' });
const pick = (data, ownerConfirmation) => chooseVerifiedProductImages({ ...data, productId: PID, variantId: data.productVariant.id, ownerConfirmation });

test('MC-1 without a confirmation the unlinked, colourless photos stay refused', () => {
  assert.throws(() => pick(read()), (e) => e.code === MEDIA_ERROR.NO_VERIFIED_SOURCE_IMAGE);
});

test('MC-2 the owner confirmation selects exactly the confirmed image, with its basis and expected hash', () => {
  const o = pick(read(), conf(11, 'b'.repeat(64)));
  assert.equal(o.length, 1);
  assert.equal(o[0].media_id, 'gid://shopify/MediaImage/11');
  assert.equal(o[0].evidence.variant, 'OWNER_CONFIRMED_LOCAL');
  assert.equal(o[0].expected_sha256, 'b'.repeat(64));
  assert.equal(o[0].variant_id, BLUE);
});

test('MC-3 a confirmation for another variant or a vanished image gives nothing', () => {
  assert.throws(() => pick(read(BLACK, 'Noir'), conf(11)), (e) => e.code === MEDIA_ERROR.NO_VERIFIED_SOURCE_IMAGE);
  assert.throws(() => pick(read(), conf(99)), (e) => e.code === MEDIA_ERROR.NO_VERIFIED_SOURCE_IMAGE);
});

test('MC-4 the contradiction checks still apply: a file named for another colour is refused even if confirmed', () => {
  assert.throws(() => pick(read(BLUE, 'Bleu', [img(11, 'item_black.jpg')]), conf(11)), (e) => e.code === MEDIA_ERROR.NO_VERIFIED_SOURCE_IMAGE);
});

const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const pillow = (() => { try { execFileSync(PY, ['-c', 'import PIL'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('MC-5 the downloaded bytes must hash to the confirmed SHA-256', { skip: !pillow && 'needs Pillow' }, async () => {
  const bytes = execFileSync(PY, ['-c', "import sys,io\nfrom PIL import Image\nb=io.BytesIO();Image.new('RGB',(1000,1000),(9,9,9)).save(b,'PNG');sys.stdout.buffer.write(b.getvalue())"]);
  const sha = createHash('sha256').update(bytes).digest('hex');
  const [c] = pick(read(), conf(11, sha));
  const ok = await fetchVerifiedProductImage(c, { fetchImpl: async () => new Response(bytes) });
  assert.equal(ok.sha256, sha);
  const [bad] = pick(read(), conf(11, 'c'.repeat(64)));
  await assert.rejects(() => fetchVerifiedProductImage(bad, { fetchImpl: async () => new Response(bytes) }), (e) => e.code === MEDIA_ERROR.INVALID_IMAGE_BYTES);
});

test('MC-6 the local store persists, replaces with history, and ignores invalid entries', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'mc-')), 'media-confirmations.json');
  const s = createMediaConfirmations({ file, now: () => new Date('2026-11-09T10:00:00Z') });
  assert.equal(s.find(PID, BLUE), null);
  s.set({ product_id: PID, variant_id: BLUE, variant_title: 'Bleu', media_id: 'gid://shopify/MediaImage/11', sha256: 'a'.repeat(64) });
  assert.equal(createMediaConfirmations({ file }).find(PID, BLUE).media_id, 'gid://shopify/MediaImage/11');
  s.set({ product_id: PID, variant_id: BLUE, media_id: 'gid://shopify/MediaImage/12', sha256: 'd'.repeat(64) });
  const d = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(d.confirmations.length, 1); assert.equal(d.history.length, 1); assert.equal(s.find(PID, BLUE).media_id, 'gid://shopify/MediaImage/12');
  assert.throws(() => s.set({ product_id: 'x', variant_id: BLUE, media_id: 'y', sha256: 'z' }), /MEDIA_CONFIRMATION_INVALID/);
  d.confirmations[0].sha256 = 'nope'; writeFileSync(file, JSON.stringify(d));
  assert.equal(s.find(PID, BLUE), null);
});
