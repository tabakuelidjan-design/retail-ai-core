// Core home top bar: pure helpers of src/sourcing/ui/home-bar.js (search ranking, company title, news states, account menu, link safety, FR/NL/EN words).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { merchantNameOf, barSources, keepSearchFocus, normalize, homeTitle, safeInternalLink, rankResults, buildEntries, resultsHtml, displayOrder, newsState, newsHtml, accountHtml } from '../src/sourcing/ui/home-bar.js';
import { barText, roleLabel } from '../src/sourcing/ui/home-bar-text.js';
import { nordlaHomeHtml } from '../src/sourcing/ui/screens/nordla-home.js';

test('title: the merchant company, else a generic title, never a built-in name', () => {
  assert.equal(homeTitle('  Atelier  Dupont ', 'fr'), 'Atelier Dupont');
  assert.equal(homeTitle(null, 'fr'), 'Tableau de bord');
  assert.equal(homeTitle('   ', 'nl'), 'Dashboard');
  assert.ok(!homeTitle(undefined).includes('Nordla'));
  const html = nordlaHomeHtml({ merchantName: 'Boulangerie <b>X</b>' });
  assert.ok(html.includes('<h1>Boulangerie &lt;b&gt;X&lt;/b&gt;</h1>'), 'escaped company name');
  assert.ok(!nordlaHomeHtml({}).includes('<h1>Nordla Core</h1>'));
  assert.ok(!nordlaHomeHtml({}).includes('>JD<'), 'no fake initials');
});

test('search: accents ignored, every word must match, label-start ranks first, short queries return nothing', () => {
  const entries = buildEntries({ nav: [{ key: 'a', label: 'Paramètres' }, { key: 'b', label: 'Stock & Achats' }], modules: [{ key: 'b', detail: 'inventaire et commandes fournisseurs' }],
    decisions: [{ id: 'd1', subject: { title: 'Achat de coques' }, human_decision: null }], connections: [{ id: 'shopify', label: 'Shopify', statusLabel: 'Connecté' }], connectionsLinked: true,
    cases: { c1: { id: 'c1', identity: { workingName: 'Gourde inox' }, supplier: { name: 'Acme' } }, c2: { id: 'c2', identity: {}, supplier: {} } } });
  assert.equal(normalize('Paramètres  X'), 'parametres x');
  assert.deepEqual(rankResults(entries, 'parametres').map((e) => e.label), ['Paramètres']);
  assert.deepEqual(rankResults(entries, 'inventaire fournisseurs').map((e) => e.label), ['Stock & Achats']);
  assert.deepEqual(rankResults(entries, 'inox acme').map((e) => e.id), ['case:c1']);
  assert.equal(rankResults(entries, 'p').length, 0);
  assert.equal(rankResults(entries, 'zzzz').length, 0);
  assert.equal(entries.some((e) => e.id === 'case:c2'), false, 'an empty case is not a result');
  assert.equal(buildEntries({ connections: [{ id: 'x', label: 'X' }], connectionsLinked: false }).length, 0, 'connections only when the screen exists');
});

test('search: only what the session holds; nothing without data; results HTML escaped and keyboard order = screen order', () => {
  assert.deepEqual(buildEntries({}), []);
  const e = buildEntries({ nav: [{ label: 'Finance' }], cases: { c: { id: 'c', identity: { workingName: '<img src=x>' }, supplier: {} } } });
  const r = displayOrder(rankResults(e, 'img'));
  const { html, count } = resultsHtml(r, 'img', 'fr', 0);
  assert.equal(count, 1); assert.ok(!html.includes('<img'), 'escaped'); assert.ok(html.includes('aria-selected="true"'));
  assert.ok(resultsHtml([], 'zzz', 'fr').html.includes('Aucun résultat pour'));
  assert.equal(resultsHtml([], 'z', 'fr').html, '');
});

test('news: empty when none or when the source does not exist (404); error otherwise; foreign links never offered', () => {
  assert.equal(newsState({ items: [] }).state, 'empty');
  assert.equal(newsState(null, { status: 404 }).state, 'empty');
  assert.equal(newsState(null, { status: 500 }).state, 'error');
  assert.equal(newsState(null, new Error('network')).state, 'error');
  const v = newsState({ items: [{ id: 'a', title: 'T', read: false, link: 'https://evil.example/x' }, { id: 'b', title: 'U', read: true, link: '/finance' }, { bad: 1 }] });
  assert.equal(v.state, 'list'); assert.equal(v.unread, 1); assert.equal(v.items.length, 2);
  const html = newsHtml(v, 'fr');
  assert.ok(!html.includes('evil.example')); assert.ok(html.includes('data-link="/finance"'));
  assert.ok(newsHtml({ state: 'empty' }, 'nl').includes('Voorlopig geen nieuws.'));
  assert.ok(newsHtml({ state: 'error' }, 'en').includes('data-hb="bell-retry"'));
  for (const l of ['//evil.example', 'https://x', 'javascript:alert(1)', '/a b', String.raw`/a\b`]) assert.equal(safeInternalLink(l), null);
  assert.equal(safeInternalLink('/?ouvrir=settings'), '/?ouvrir=settings');
});

test('account menu: session shows role + sign-out; local token has no sign-out; security entry only when served', () => {
  const s = accountHtml({ merchantName: 'Atelier', role: 'OWNER', session: true, security: true });
  assert.ok(s.includes('Propriétaire') && s.includes('data-hb="logout"') && s.includes('data-hb="security"') && s.includes('data-hb="settings"'));
  const l = accountHtml({ session: false });
  assert.ok(!l.includes('data-hb="logout"') && l.includes('Mode local'));
  assert.ok(!accountHtml({ session: true, role: 'MEMBER' }).includes('data-hb="security"'));
  assert.equal(roleLabel('WEIRD'), 'WEIRD'); assert.equal(roleLabel(null), '');
});

test('words: FR, NL and EN all present for every key used; unknown language falls back to French', () => {
  for (const k of ['generic_title', 'search_placeholder', 'bell', 'bell_empty', 'account_logout', 'role_OWNER']) {
    const set = new Set(['fr', 'nl', 'en'].map((l) => barText(k, l))); assert.equal(set.size >= 2, true, k);
    for (const l of ['fr', 'nl', 'en']) assert.ok(barText(k, l).length > 0);
  }
  assert.equal(barText('bell', 'de'), barText('bell', 'fr'));
  assert.ok(nordlaHomeHtml({ lang: 'nl' }).includes('Zoeken in Nordla'));
});

test('company name: only the authorised status answer, only a non-empty string; otherwise the generic title; no client name in the code', () => {
  assert.equal(merchantNameOf({ merchant: { name: ' Atelier Dupont ' } }), 'Atelier Dupont');
  for (const bad of [null, {}, { merchant: null }, { merchant: { name: '' } }, { merchant: { name: '  ' } }, { merchant: { name: 42 } }]) assert.equal(merchantNameOf(bad), null);
  assert.equal(homeTitle(merchantNameOf({ merchant: null })), 'Tableau de bord');
  for (const f of ['home-bar.js', 'home-bar-text.js', 'screens/nordla-home.js']) {
    const src = readFileSync(new URL(`../src/sourcing/ui/${f}`, import.meta.url), 'utf8');
    assert.ok(!/habb|dupont/i.test(src.replace(/Atelier Dupont/g, '')), `${f}: a client name is hard-coded`);
  }
});

test('optional sources: the bar asks for notifications / preferences only where the server says they exist', () => {
  assert.equal(barSources(null), null);
  assert.deepEqual(barSources([{ key: 'core' }]), { notifications: false, preferences: false });
  assert.deepEqual(barSources([{ key: 'core', notifications_inbox: true, preferences_api: false }]), { notifications: true, preferences: false });
  assert.deepEqual(barSources([{ key: 'finance' }]), { notifications: false, preferences: false });
  assert.equal(newsState('UNAVAILABLE').state, 'unavailable');
  assert.ok(newsHtml({ state: 'unavailable' }, 'fr').includes('ne sont pas disponibles pour cet espace'));
  assert.ok(newsHtml({ state: 'unavailable' }, 'nl').includes('niet beschikbaar'));
  assert.ok(!newsHtml({ state: 'unavailable' }, 'fr').includes('Aucune nouveauté'), 'no fake empty list');
});

test('focus: a repaint that replaces the search field gives back focus, caret and the phone search row', () => {
  const make = (id) => { const el = { id, value: 'sour', selectionStart: 2, selectionEnd: 4, focused: false, focus() { this.focused = true; doc.activeElement = this; }, setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }, dispatchEvent(ev) { this.events.push(ev.type); return true; }, events: [] }; return el; };
  const home = { cls: new Set(['nx-hb-search-open']), classList: { add(c) { home.cls.add(c); } } };
  let field = make('nx-hq'); const doc = { activeElement: field, getElementById: () => field, querySelector: (s) => (s === '.nx-home.nx-hb-search-open' ? (home.cls.has('nx-hb-search-open') ? home : null) : home) };
  field.focused = true; globalThis.document = doc;
  try {
    let n = 0;
    const repaint = keepSearchFocus(() => { n += 1; home.cls.clear(); field = make('nx-hq'); field.value = 'sour'; field.selectionStart = field.selectionEnd = 0; doc.activeElement = { id: 'body' }; return 'r'; });
    assert.equal(repaint(), 'r'); assert.equal(n, 1);
    assert.ok(field.focused, 'focus restored'); assert.deepEqual([field.selectionStart, field.selectionEnd], [2, 4], 'caret restored');
    assert.ok(home.cls.has('nx-hb-search-open'), 'phone search row kept open'); assert.deepEqual(field.events, ['input'], 'result list drawn again');
    // another element had the focus: nothing is stolen
    doc.activeElement = { id: 'other' }; const other = make('nx-hq'); field = other; keepSearchFocus(() => 1)(); assert.equal(other.focused, false);
  } finally { delete globalThis.document; }
});

test('language: the bar follows the Core\'s ONE language choice (core-language.js), has no language of its own, and repaints on its event', () => {
  const bar = readFileSync(new URL('../src/sourcing/ui/home-bar.js', import.meta.url), 'utf8');
  const salon = readFileSync(new URL('../src/sourcing/ui/screens/salon.js', import.meta.url), 'utf8');
  assert.match(bar, /const lang = \(\) => currentLanguage\(\)/);
  assert.match(bar, /addEventListener\?\.\(LANG_EVENT, \(\) => repaintHome\(\)\)/);
  assert.ok(!/homeLang/.test(bar) && !/homeLang/.test(salon), 'no private language state left');
  assert.match(salon, /lang: currentLanguage\(\)/);
});
