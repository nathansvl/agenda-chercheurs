// Passe 3 (P3-04, 01/12/2026) : page affichée quand la base ne répond pas (coupure ou lenteur de Neon). Avant : pile du code
// en anglais (« Query read timeout »), déconnexion apparente, puis une fausse page 404. Désormais un message calme dans la
// langue de la personne, sans rien de technique, un bouton « Réessayer » et une nouvelle tentative automatique.
// Page autonome : elle ne lit rien dans la base et ne dépend d'aucun composant qui pourrait le faire.
import type { Langue } from '../i18n';

const TEXTES: Record<Langue, { titre: string; texte: string; bouton: string; auto: string }> = {
  fr: { titre: 'Un instant', texte: "L'agenda met plus de temps que prévu à répondre. Rien n'est perdu : tes réglages et ta session sont intacts.", bouton: 'Réessayer', auto: 'Nouvel essai automatique dans {n} s.' },
  en: { titre: 'Just a moment', texte: 'The calendar is taking longer than usual to respond. Nothing is lost: your settings and your session are intact.', bouton: 'Try again', auto: 'Trying again automatically in {n} s.' },
  de: { titre: 'Einen Moment', texte: 'Der Kalender braucht länger als sonst. Nichts ist verloren: deine Einstellungen und deine Sitzung sind unverändert.', bouton: 'Erneut versuchen', auto: 'Neuer Versuch automatisch in {n} s.' },
  es: { titre: 'Un momento', texte: 'La agenda tarda más de lo previsto en responder. No se ha perdido nada: tus ajustes y tu sesión están intactos.', bouton: 'Reintentar', auto: 'Nuevo intento automático en {n} s.' },
  it: { titre: 'Un momento', texte: "L'agenda impiega più tempo del previsto a rispondere. Non si è perso nulla: le tue impostazioni e la tua sessione sono intatte.", bouton: 'Riprova', auto: 'Nuovo tentativo automatico tra {n} s.' },
};

export function pageIndisponible(langue: Langue, api: boolean): Response {
  const x = TEXTES[langue] ?? TEXTES.fr;
  const entetes = { 'Retry-After': '10', 'Cache-Control': 'no-store' };
  if (api) return new Response(JSON.stringify({ erreur: 'indisponible', message: x.texte }), { status: 503, headers: { ...entetes, 'Content-Type': 'application/json; charset=utf-8' } });
  const n = 10;
  const html = `<!doctype html><html lang="${langue}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${x.titre} | Aux aguets</title><meta name="robots" content="noindex">
<style>
:root{--papier:#f6f3ec;--encre:#141414;--gris:#5a5a5a}
@media (prefers-color-scheme:dark){:root{--papier:#141414;--encre:#f6f3ec;--gris:#b5b5b5}}
body{margin:0;background:var(--papier);color:var(--encre);font:400 1.0625rem/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-inline-size:560px;margin:0 auto;padding:18vh 16px 48px}
h1{font-size:2rem;line-height:1.1;margin:0 0 16px}
p{margin:0 0 16px}.note{color:var(--gris);font-size:.9375rem}
button{font:700 1rem/1 inherit;font-family:inherit;min-block-size:48px;padding:0 24px;border:2px solid var(--encre);background:var(--encre);color:var(--papier);cursor:pointer}
button:focus-visible{outline:3px solid var(--encre);outline-offset:3px}
</style></head><body><main>
<h1>${x.titre}</h1><p>${x.texte}</p>
<p><button type="button" onclick="location.reload()">${x.bouton}</button></p>
<p class="note" role="status" aria-live="polite" id="auto">${x.auto.replace('{n}', String(n))}</p>
</main><script>(function(){var n=${n},e=document.getElementById('auto'),m=${JSON.stringify(x.auto)};var t=setInterval(function(){n--;if(n<=0){clearInterval(t);location.reload();return;}e.textContent=m.replace('{n}',n);},1000);})();</script>
</body></html>`;
  return new Response(html, { status: 503, headers: { ...entetes, 'Content-Type': 'text/html; charset=utf-8' } });
}
