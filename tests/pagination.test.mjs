// Tests de collecte/pagination.mjs (07/12/2026).
//   node --test tests/pagination.test.mjs            : cas écrits à la main, sans réseau
//   RESEAU=1 node --test tests/pagination.test.mjs   : plus trois agendas paginés réels (une requête par page, robots.txt lu)
import test from 'node:test';
import assert from 'node:assert/strict';
import { liensPagination, sansCommun, texteFlux, estFlux } from '../collecte/pagination.mjs';

const texteDe = (html) => html.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim();

test('Drupal : ?page=N sur la même adresse, la première page (page=0) écartée, les filtres refusés', () => {
  const html = `<a href="?page=0">1</a><a href="?page=1">2</a><a href="?page=2">3</a><a href="?page=11">Dernier</a>
    <a href="/fr/agenda?f%5B0%5D=activites%3A181">Conférences</a><a href="/fr/agenda?f%5B0%5D=activites%3A181&amp;page=1">2</a>
    <a href="/fr/autre?page=2">ailleurs</a><a href="https://autre.example/fr/agenda?page=3">autre site</a>`;
  const l = liensPagination(html, 'https://musee.example/fr/agenda', 'https://musee.example/fr/agenda');
  assert.deepEqual(l.map(x => x.url), ['https://musee.example/fr/agenda?page=1', 'https://musee.example/fr/agenda?page=2', 'https://musee.example/fr/agenda?page=11']);
});

test('les filtres de l\'adresse enregistrée sont gardés', () => {
  const src = 'https://musee.example/fr/agenda?type=conf';
  const html = `<a href="?type=conf&page=2">2</a><a href="?type=expo&page=2">2</a><a href="?page=2">2</a>`;
  assert.deepEqual(liensPagination(html, src, src).map(x => x.url), ['https://musee.example/fr/agenda?type=conf&page=2']);
});

test('WordPress : /page/N/, www ou non, la page 1 écartée', () => {
  const src = 'https://labo.example/agenda/';
  const html = `<a class="page-numbers" href="https://www.labo.example/agenda/page/1/">1</a><a href="https://labo.example/agenda/page/2/">2</a>
    <a href="https://labo.example/agenda/page/3/">3</a><a href="https://labo.example/agenda/evenement-x/">Événement</a>`;
  assert.deepEqual(liensPagination(html, src, src).map(x => x.cle), [2, 3]);
});

test('rel="next" et « Suivant » sans numéro, mais pas « Article suivant » ni un fichier', () => {
  const src = 'https://ufr.example/seminaires';
  const html = `<link rel="next" href="/seminaires?start=20"><a href="/seminaires?offset=40">Suivant</a>
    <a href="/seminaires/billet-12">Article suivant</a><a href="/seminaires?page=2.pdf">x</a>`;
  const l = liensPagination(html, src, src);
  assert.deepEqual(l.map(x => x.url), ['https://ufr.example/seminaires?start=20', 'https://ufr.example/seminaires?offset=40']);
});

test('lignes communes (menus, pied) retirées des pages suivantes', () => {
  const p1 = 'Menu\nAgenda\nÉvénement A\nÉvénement B\nPied\nMentions';
  const p2 = 'Menu\nAgenda\nÉvénement C\nPied\nMentions';
  assert.equal(sansCommun(p1, p2), 'Événement C');
});

test('flux RSS lu billet par billet, entités décodées', () => {
  const xml = `<?xml version="1.0"?><rss><channel><title>Carnet</title><item><title>Journ&#233;e d&#8217;étude</title>
    <link>https://c.hypotheses.org/1</link><pubDate>Mon, 30 Nov 2026 06:34:09 +0000</pubDate>
    <description><![CDATA[<p>Mercredi 3 février 2027, Inspe&#46;&#46;&#46;</p>]]></description></item></channel></rss>`;
  assert.ok(estFlux('application/rss+xml; charset=UTF-8', xml));
  assert.ok(!estFlux('text/html', '<!doctype html><html>'));
  const t = texteFlux(xml, texteDe);
  assert.match(t, /Billet : Journée d’étude/);
  assert.match(t, /Adresse : https:\/\/c\.hypotheses\.org\/1/);
  assert.match(t, /Mercredi 3 février 2027, Inspe\.\.\./);
});

// Agendas paginés réels, relevés le 07/12/2026 (la mesure en a trouvé sur les sources actives).
const REELS = (process.env.REELS ?? ['https://www.museedesconfluences.fr/fr/agenda', 'http://crjfc.univ-fcomte.fr/agenda/',
  'https://agorantic.univ-avignon.fr/category/manifestations/', 'https://arthistory.uchicago.edu/happenings/events'].join(',')).split(',');
const UA = 'Mozilla/5.0 (compatible; agenda-chercheurs/0.1; relecture hebdomadaire des agendas de la recherche)';
for (const url of REELS) {
  test('réel : ' + url, { skip: !process.env.RESEAU }, async () => {
    const rep = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    assert.ok(rep.ok, 'HTTP ' + rep.status);
    const liens = liensPagination(await rep.text(), rep.url, url);
    assert.ok(liens.length >= 1, 'aucune page suivante trouvée');
    await new Promise(r => setTimeout(r, 1000));
    const p2 = await fetch(liens[0].url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    assert.ok(p2.ok, 'page suivante HTTP ' + p2.status);
  });
}

test('page d\'archives : années révolues, sauf une année isolée en pied de page', async () => {
  const { pageArchivee } = await import('../collecte/pagination.mjs');
  assert.ok(pageArchivee('12 mars 2025\n3 avril 2025\n2024\n2025\n9 mai 2025\n© 2026', 2026));
  assert.ok(!pageArchivee('10 décembre 2026\n21 janvier 2027\n2026\n2025\n2027', 2026));
  assert.ok(!pageArchivee('2025 2024', 2026));   // trop peu d'années pour juger
});
