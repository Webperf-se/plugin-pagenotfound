import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HarAnalyzer } from '../../lib/harAnalyzer.js';

function knowledge(lang, bodyText) {
  return {
    url: 'https://example.com/missing',
    group: 'example.com',
    'is-page-not-found-page': true,
    issues: {},
    lang,
    'page-title': 'Lorem',
    h1: 'Lorem',
    'body-text': bodyText,
    'status-code': 404,
    'other-404-responses': []
  };
}

function severity(analyzer, lang, bodyText, rule) {
  const data = knowledge(lang, bodyText);
  analyzer.addIssuesFromKnowledgeData(data);
  return data.issues[rule].severity;
}

const analyzer = new HarAnalyzer();

test('locale code is the primary subtag in lowercase', () => {
  assert.equal(analyzer.getLocaleCode('de-DE'), 'de');
  assert.equal(analyzer.getLocaleCode('SV'), 'sv');
  assert.equal(analyzer.getLocaleCode('en-GB'), 'en');
  assert.equal(analyzer.getLocaleCode('fr_FR'), 'fr');
});

test('norwegian written forms use the no locale', () => {
  assert.equal(analyzer.getLocaleCode('nb-NO'), 'no');
  assert.equal(analyzer.getLocaleCode('nn'), 'no');
});

test('missing lang gives no locale code', () => {
  assert.equal(analyzer.getLocaleCode(undefined), undefined);
  assert.equal(analyzer.getLocaleCode(''), undefined);
});

test('swedish and english locales are loaded without duplicates', () => {
  assert.ok(analyzer.locales.sv.length > 20);
  assert.ok(analyzer.locales.en.length > 20);
  assert.equal(new Set(analyzer.locales.sv).size, analyzer.locales.sv.length);
  assert.equal(new Set(analyzer.locales.en).size, analyzer.locales.en.length);
});

test('matching ignores case', () => {
  assert.equal(severity(analyzer, 'sv', 'Hoppsan! Sidan du letar efter verkar ha försvunnit.', 'no-valid-not-found-text-in-body'), 'resolved');
  assert.equal(severity(analyzer, 'en', 'PAGE NOT FOUND. Check the URL.', 'no-valid-not-found-text-in-body'), 'resolved');
});

test('swedish page without a known phrase fails the text rule', () => {
  assert.equal(severity(analyzer, 'sv', 'Välkommen till vår webbplats.', 'no-valid-not-found-text-in-body'), 'warning');
});

test('unsupported language gets the locale warning and is checked against every locale', () => {
  const data = knowledge('xx', 'This page could not be found.');
  analyzer.addIssuesFromKnowledgeData(data);
  assert.equal(data.issues['no-unsupported-locale-use'].severity, 'warning');
  assert.equal(data.issues['no-valid-not-found-text-in-body'].severity, 'resolved');
});

test('unsupported language without any known phrase fails both rules', () => {
  const data = knowledge('xx', 'Lorem ipsum dolor sit amet.');
  analyzer.addIssuesFromKnowledgeData(data);
  assert.equal(data.issues['no-unsupported-locale-use'].severity, 'warning');
  assert.equal(data.issues['no-valid-not-found-text-in-body'].severity, 'warning');
});

test('missing lang is checked against every locale without a locale warning', () => {
  const data = knowledge(undefined, 'Sidan kunde inte hittas.');
  analyzer.addIssuesFromKnowledgeData(data);
  assert.equal(data.issues['no-unsupported-locale-use'].severity, 'resolved');
  assert.equal(data.issues['no-valid-not-found-text-in-body'].severity, 'resolved');
});

test('a german page is not matched against swedish phrases', () => {
  // Fails until locale/de.json exists; the phrase is a common German 404 wording.
  const data = knowledge('de', 'Die angeforderte Seite wurde leider nicht gefunden.');
  analyzer.addIssuesFromKnowledgeData(data);
  assert.equal(data.issues['no-unsupported-locale-use'].severity, 'resolved');
  assert.equal(data.issues['no-valid-not-found-text-in-body'].severity, 'resolved');
});

test('every locale file loads and matches a phrase seen on a real page', () => {
  const samples = {
    da: 'Hov, siden findes ikke. Den kan være blevet flyttet eller slettet.',
    de: 'Die aufgerufene Seite existiert nicht.',
    en: 'The page could not be found.',
    es: 'Lo sentimos, no podemos encontrar la página que estás buscando.',
    fi: 'Sivua ei löytynyt. Sivun osoite on väärin.',
    fr: 'La page que vous recherchez n’existe plus.',
    is: 'Síðan sem þú leitaðir að fannst því miður ekki.',
    it: 'Ci dispiace ma la pagina che stai cercando non è stata trovata.',
    no: 'Beklager, vi finner ikke siden du leter etter.',
    sv: 'Sidan kunde inte hittas.'
  };
  assert.deepEqual(Object.keys(analyzer.locales).sort(), Object.keys(samples).sort());
  for (const [lang, text] of Object.entries(samples)) {
    assert.equal(severity(analyzer, lang, text, 'no-valid-not-found-text-in-body'), 'resolved', lang);
    assert.equal(severity(analyzer, lang, text, 'no-unsupported-locale-use'), 'resolved', lang);
  }
});

test('nynorsk wording is covered by the no locale', () => {
  assert.equal(severity(analyzer, 'no', 'Sida finst ikkje lenger.', 'no-valid-not-found-text-in-body'), 'resolved');
});

test('wording only in the title still counts', () => {
  const data = knowledge('fr', 'Retour à la page d’accueil.');
  data['page-title'] = 'Oups ! Page introuvable';
  analyzer.addIssuesFromKnowledgeData(data);
  assert.equal(data.issues['no-valid-not-found-text-in-body'].severity, 'resolved');
});

test('a phrase must start a word', () => {
  // Seen on real start pages: "DevOps", "product drops" and "prebuilt themes"
  // used to match "ops" and "rebuilt".
  assert.equal(analyzer.hasNotFoundText('GitLab The One DevOps Platform', ['oops']), false);
  assert.equal(analyzer.hasNotFoundText('Use prebuilt themes.', ['rebuilt']), false);
  assert.equal(analyzer.hasNotFoundText('The site has been rebuilt.', ['rebuilt']), true);
  assert.equal(analyzer.hasNotFoundText('Oops! That page is gone.', ['oops']), true);
});

test('a phrase may be followed by more letters', () => {
  assert.equal(analyzer.hasNotFoundText('Länken är trasiga.', ['trasig']), true);
  assert.equal(analyzer.hasNotFoundText('Sidan kunde inte hittas.', ['inte hitta']), true);
});

test('typographic apostrophes match the phrase list', () => {
  assert.equal(severity(analyzer, 'en', 'Sorry, we can’t find that page.', 'no-valid-not-found-text-in-body'), 'resolved');
});

test('cannot written as one word still matches', () => {
  assert.equal(severity(analyzer, 'en', 'We cannot find the page you asked for.', 'no-valid-not-found-text-in-body'), 'resolved');
});

test('an english start page is not taken for a page not found page', () => {
  // Wording from real start pages that used to pass the text rule.
  const startPages = [
    'Sticking to a budget doesn’t mean missing out.',
    'Sorry, you need to enable JavaScript to visit this website.',
    'Search the index on the left. Found a bug? Report it.',
    'Shopify Capital runs strong, even during your most epic product drops.',
    'Everything you need moved to one place. Removed the clutter.'
  ];
  for (const text of startPages) {
    assert.equal(severity(analyzer, 'en', text, 'no-valid-not-found-text-in-body'), 'warning', text);
  }
});

test('english page not found wording from real sites passes', () => {
  const pages = [
    'Page not found',
    'This page cannot be found. The file has been moved or deleted.',
    'Sorry, we couldn’t find that page.',
    'The page you requested does not exist.',
    'You may have followed a broken link.'
  ];
  for (const text of pages) {
    assert.equal(severity(analyzer, 'en', text, 'no-valid-not-found-text-in-body'), 'resolved', text);
  }
});

async function knowledgeFromHtml(html) {
  const textAnalyzer = new HarAnalyzer();
  const url = 'https://example.com/missing';
  textAnalyzer.groups.example = { 'page-not-found-url': url };
  return textAnalyzer.createKnowledgeFromData(
    { page: { url, content: html, status: 404 }, '404s': [] }, url, 'example');
}

test('body text leaves out style and noscript content', async () => {
  // un.org had its CSS in the body, and "float: left" passed the text rule.
  const data = await knowledgeFromHtml(`<!DOCTYPE html><html lang="en"><head><title>404 page</title></head><body>
    <style>.icon { float: left; content: "Page not found"; }</style>
    <noscript>Sorry, you need to enable JavaScript.</noscript>
    <h1>Welcome</h1>
    <p>Visible text.</p></body></html>`);
  assert.equal(data['body-text'], 'Welcome Visible text.');
  assert.equal(data.issues['no-valid-not-found-text-in-body'].severity, 'warning');
});

function page(body) {
  return `<!DOCTYPE html><html lang="en"><head><title>404</title></head><body>${body}</body></html>`;
}

test('text of adjacent block elements is not glued together', async () => {
  const data = await knowledgeFromHtml(page(
    '<h1>Welcome</h1><p>Visible text.</p><ul><li>One</li><li>Two</li></ul><div>Three<br>Four</div>'));
  assert.equal(data['body-text'], 'Welcome Visible text. One Two Three Four');
});

test('inline elements do not split words', async () => {
  const data = await knowledgeFromHtml(page('<p><b>W</b>elcome, page <em>not</em>&nbsp;found.</p>'));
  assert.equal(data['body-text'], 'Welcome, page not found.');
});

test('a phrase split over a heading and a paragraph is found', async () => {
  // Without a space between the elements "Page not found" read "Page not foundThe".
  const data = await knowledgeFromHtml(page('<h1>Error</h1><p>We could not find the page.</p>'));
  assert.equal(data['body-text'], 'Error We could not find the page.');
  assert.equal(data.issues['no-valid-not-found-text-in-body'].severity, 'resolved');
});
