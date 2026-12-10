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
  assert.equal(severity(analyzer, 'sv', 'HOPPSAN! SIDAN KUNDE INTE HITTAS.', 'no-valid-not-found-text-in-body'), 'resolved');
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
    'Everything you need moved to one place. Removed the clutter.',
    'A place where answers and hope can be found.',
    'Some endpoints are not available.',
    'Analytics with a broken links checker.',
    'The risk that the treatment does not work at all increases.'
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
    'That page can’t be found.'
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

test('a header inside the main content is kept, the site header is not', async () => {
  // WordPress writes <article><header><h1>…</h1></header>. Only a header
  // outside article, aside, main, nav and section is the site banner.
  const data = await knowledgeFromHtml(page(
    '<header>Meny Sök</header>' +
    '<article><header><h1>Sidan hittades inte</h1></header><p>Prova att söka.</p></article>' +
    '<section><header>Tips</header><p>Gå till startsidan.</p></section>' +
    '<footer>Kontakt</footer>'));
  assert.equal(data['body-text'], 'Sidan hittades inte Prova att söka. Tips Gå till startsidan.');
});

test('a header inside main is kept', async () => {
  const data = await knowledgeFromHtml(page(
    '<header>Meny</header><main><header><h1>Page not found</h1></header><p>Try the search.</p><footer>Last updated</footer></main>'));
  assert.equal(data['body-text'], 'Page not found Try the search. Last updated');
});

test('nav is left out also inside main', async () => {
  const data = await knowledgeFromHtml(page(
    '<main><nav>Home › Page not found</nav><p>Try the search.</p></main>'));
  assert.equal(data['body-text'], 'Try the search.');
});

test('a form around the whole page keeps its text but not its controls', async () => {
  // ASP.NET Web Forms puts the whole page in one form element.
  const data = await knowledgeFromHtml(page(
    '<form><main><h1>Sidan hittades inte</h1><p>Prova att söka.</p>' +
    '<label>Sök <input value="sökord"></label><button>Sök</button>' +
    '<select><option>Alla</option></select><textarea>Fritext</textarea></main></form>'));
  assert.equal(data['body-text'], 'Sidan hittades inte Prova att söka. Sök');
});

test('text outside an empty main does not count as body text', async () => {
  const data = await knowledgeFromHtml(page('<p>The page could not be found.</p><main></main>'));
  assert.equal(data['body-text'], '');
  assert.equal(data.issues['no-valid-text-found'].severity, 'error');
});

test('a page with scripts but no text is reported as probably rendered by JavaScript', async () => {
  const data = await knowledgeFromHtml(page('<div id="root"></div><script src="/app.js"></script>'));
  assert.equal(data.issues['no-valid-text-found'].severity, 'error');
  assert.match(data.issues['no-valid-text-found'].subIssues[0].text, /JavaScript/);
});

test('a page without scripts and without text is not blamed on JavaScript', async () => {
  const data = await knowledgeFromHtml(page('<div></div>'));
  assert.equal(data.issues['no-valid-text-found'].subIssues[0].text, 'No valid body text found');
});

test('a form around the whole page without main keeps its text', async () => {
  const data = await knowledgeFromHtml(page(
    '<form><div><h1>Sidan hittades inte</h1><p>Prova att söka.</p></div></form>'));
  assert.equal(data['body-text'], 'Sidan hittades inte Prova att söka.');
});

test('a feedback form in the content does not count as the message', async () => {
  // Seen on real pages: "Jag hittar inte den information jag söker" in a
  // feedback form and "Vilken adress har sidan med den trasiga länken?" in a
  // form for reporting broken links.
  const data = await knowledgeFromHtml(page(
    '<main><h1>Välkommen</h1><p>Nyheter från kommunen.</p>' +
    '<form><label>Jag hittar inte den information jag söker</label>' +
    '<p>Någonting gick fel, försök igen.</p></form></main>'));
  assert.equal(data['body-text'], 'Välkommen Nyheter från kommunen.');
  assert.equal(data.issues['no-valid-not-found-text-in-body'].severity, 'warning');
});

test('a page in swedish with the not found text in english fails, and says why', () => {
  // Many Swedish sites keep the English wording of their theme or framework.
  // A visitor who reads Swedish gets the message in another language, and
  // a screen reader reads it with Swedish pronunciation.
  for (const text of ["Oops! That page can't be found.", 'This page could not be found.']) {
    const data = knowledge('sv', text);
    analyzer.addIssuesFromKnowledgeData(data);
    const issue = data.issues['no-valid-not-found-text-in-body'];
    assert.equal(issue.severity, 'warning', text);
    assert.match(issue.subIssues[0].text, /English/, text);
    assert.match(issue.subIssues[0].text, /Swedish/, text);
    assert.equal(data.issues['no-unsupported-locale-use'].severity, 'resolved', text);
  }
});

test('a page without not found text in any language gets no language note', () => {
  const data = knowledge('sv', 'Välkommen till vår webbplats.');
  analyzer.addIssuesFromKnowledgeData(data);
  assert.equal(data.issues['no-valid-not-found-text-in-body'].subIssues[0].text, undefined);
});

test('swedish not found wording from real sites passes', () => {
  const pages = [
    'Den här sidan verkar inte finnas.',
    'Hej, den här sidan finns tyvärr inte',
    'Sidan hittas inte (404)',
    'Sidan hittades ej',
    'Den här sidan kan inte visas',
    'Det verkar som om inget hittades på denna plats.',
    'Förlåt, det går inte att hitta sidan.',
    'Ojdå, vi kunde inte hitta det du letar efter!',
    'Ojdå, här var det tomt',
    'Sidan har flyttats eller finns inte längre.'
  ];
  for (const text of pages) {
    assert.equal(severity(analyzer, 'sv', text, 'no-valid-not-found-text-in-body'), 'resolved', text);
  }
});

test('swedish text from ordinary pages is not taken for a not found message', () => {
  // Wording from real start pages and inner pages that used to pass.
  const pages = [
    'Har du stött på något som är trasigt i stadens trafik- eller utemiljö?',
    'Du kan också göra en spontanansökan om du inte hittar något ledigt jobb just nu.',
    'Något viktigare finns inte! Varmt välkommen att bli medlem.',
    'Tack för meddelande! Kunde inte skicka meddelande.',
    'Anita flyttade två gånger under 2014.',
    'I flera branscher saknas personal.',
    'Kylskåp eller frys som inte fungerar.',
    'Vi har flyttat en våning upp och finns på plan två.',
    'Vi hittar inte ett enda fel och är supernöjda.'
  ];
  for (const text of pages) {
    assert.equal(severity(analyzer, 'sv', text, 'no-valid-not-found-text-in-body'), 'warning', text);
  }
});

test('an empty list on an ordinary english page is not a not found message', () => {
  for (const text of ['Could not find any posts.', 'No results found.']) {
    assert.equal(severity(analyzer, 'en', text, 'no-valid-not-found-text-in-body'), 'warning', text);
  }
});

test('help text in an faq is not taken for a not found message', () => {
  assert.equal(severity(analyzer, 'sv', 'Skulle du inte hitta det du söker, kontakta oss.', 'no-valid-not-found-text-in-body'), 'warning');
});

test('the language note names one language and ignores words shared by several', () => {
  // "oops" and "error 404" are in several phrase lists and say nothing
  // about the language of the text.
  const data = knowledge('sv', "Oops! That page can't be found.");
  analyzer.addIssuesFromKnowledgeData(data);
  assert.equal(data.issues['no-valid-not-found-text-in-body'].subIssues[0].text,
    "Not found text found in English, but the page's language is Swedish");
  const shared = knowledge('sv', 'Error 404 - Oops');
  analyzer.addIssuesFromKnowledgeData(shared);
  assert.equal(shared.issues['no-valid-not-found-text-in-body'].subIssues[0].text, undefined);
});

test('norwegian not found wording from real sites passes', () => {
  const pages = [
    'Beklager, vi kan ikke finne denne siden.',
    'Det er visst ingenting her',
    'Siden du leter etter finnes ikke lenger.',
    'Vi finner ikke siden du leter etter.',
    'Sida finst ikkje.',
    'Siden har blitt flyttet eller slettet.'
  ];
  for (const text of pages) {
    assert.equal(severity(analyzer, 'no', text, 'no-valid-not-found-text-in-body'), 'resolved', text);
  }
});

test('norwegian text from ordinary pages is not taken for a not found message', () => {
  // Wording from real Norwegian municipality pages that used to pass.
  const pages = [
    'Postlistene blir dessverre forsinket. Vi beklager forsinkelsen.',
    'Fra mandag kan du ikke lenger betale med kontanter om bord på bussen.',
    'Brevet kan havne på feil adresse eller lignende.',
    'Noen adresser i sameier finner ikke sin tømmekalender.',
    'Hvis du vil se dokumenter du ikke finner i journalen, kan du sende en henvendelse.',
    'Kokevarselet er fjernet for husstander i området.',
    'Pneumovax er ikke lenger tilgjengelig.',
    'Digitale helsetenester er ikkje tilgjengelege for alle.',
    'Sjekk adressen din i folkeregisteret.'
  ];
  for (const text of pages) {
    assert.equal(severity(analyzer, 'no', text, 'no-valid-not-found-text-in-body'), 'warning', text);
  }
});

test('finnish, danish and icelandic not found wording from real sites passes', () => {
  const pages = {
    fi: [
      'Valitettavasti etsimääsi sivua ei löytynyt.',
      'Sisältöä ei löytynyt. Etsimäsi sisältö on joko poistunut tai siirtynyt.',
      'Kohdetta ei löydy',
      'Näyttää, ettei sivua löydy.',
      'Pyydettyä resurssia ei löytynyt.',
      'Päädyit virhesivulle. Onko osoite oikein?'
    ],
    da: [
      'Siden findes ikke.',
      'Siden du leder efter findes desværre ikke.',
      'Vi kan desværre ikke finde den side.',
      'Siden blev ikke fundet.',
      'Siden er muligvis slettet eller flyttet.'
    ],
    is: [
      'Síðan fannst því miður ekki.',
      'Síðan gæti hafa verið fjarlægð eða færð.'
    ]
  };
  for (const [lang, texts] of Object.entries(pages)) {
    for (const text of texts) {
      assert.equal(severity(analyzer, lang, text, 'no-valid-not-found-text-in-body'), 'resolved', `${lang}: ${text}`);
    }
  }
});

test('finnish, danish and icelandic text from ordinary pages is not taken for a not found message', () => {
  // Wording from real municipality pages that used to pass.
  const pages = {
    fi: [
      'Tapahtumia ei löytynyt!',
      'Mikäli henkilölle ei löydy henkilökohtaista puhelinnumeroa, voit soittaa vaihteeseen.',
      'Matkasubventio ei ole enää voimassa.',
      'Syynä on yleensä se, että liite on poistettu.',
      'Pyörätie on poissa käytöstä. Pahoittelemme haittaa.',
      'Jokin meni pieleen tilauksen tallentamisessa.'
    ],
    da: [
      'Larven er ikke fundet i kommunen.',
      'Du er flyttet til en kommune med gode rammer.',
      'Søgning i kortene virker desværre ikke i alle browsere. Vi arbejder på sagen og beklager ulejligheden.',
      'Den sidste store fiskespærring er fjernet.'
    ],
    is: [
      'Við biðjumst velvirðingar á þeim óþægindum sem þetta kann að valda.'
    ]
  };
  for (const [lang, texts] of Object.entries(pages)) {
    for (const text of texts) {
      assert.equal(severity(analyzer, lang, text, 'no-valid-not-found-text-in-body'), 'warning', `${lang}: ${text}`);
    }
  }
});

test('a 404 label or an interjection alone is not a not found message', () => {
  // "Error 404" names the status and "Oops" shows a feeling. Neither tells
  // a visitor that the page does not exist, so neither is enough.
  const pages = {
    da: ['Fejl 404', '404-fejl', 'Hovsa!'],
    de: ['Fehler 404', '404-Fehler', 'Error 404', 'Oops!', 'Hoppla!'],
    en: ['Error 404', 'Oops!'],
    es: ['Error 404'],
    fi: ['Virhe 404', '404-virhe', 'Virhesivu', 'Hups!', 'Hupsista!'],
    fr: ['Erreur 404', 'Oups !', 'Ooops !'],
    is: ['Villa 404', '404 villa', 'Villusíða'],
    it: ['Errore 404', 'Error 404', 'Oops!'],
    no: ['404-feil', 'Feil 404'],
    sv: ['Hoppsan!', 'Fel 404']
  };
  for (const [lang, texts] of Object.entries(pages)) {
    for (const text of texts) {
      assert.equal(severity(analyzer, lang, text, 'no-valid-not-found-text-in-body'), 'warning', `${lang}: ${text}`);
    }
  }
});
