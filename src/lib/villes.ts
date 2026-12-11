// P4-22 (passe 4, 02/12/2026) : dans l'interface anglaise, les villes restaient en français (« Londres », « Lisbonne », P3) :
// la base les garde comme la source ou le géocodage les a écrites. Traduction à l'affichage seulement, pour les villes
// étrangères courantes qui ont un nom français différent ; les autres restent telles quelles.
type Langue = 'fr' | 'en' | 'de' | 'es' | 'it';
const cle = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

// Nom français → [anglais, allemand, espagnol, italien].
const VILLES: Record<string, [string, string, string, string]> = {
  'Londres': ['London', 'London', 'Londres', 'Londra'],
  'Lisbonne': ['Lisbon', 'Lissabon', 'Lisboa', 'Lisbona'],
  'Bruxelles': ['Brussels', 'Brüssel', 'Bruselas', 'Bruxelles'],
  'Genève': ['Geneva', 'Genf', 'Ginebra', 'Ginevra'],
  'Bâle': ['Basel', 'Basel', 'Basilea', 'Basilea'],
  'Munich': ['Munich', 'München', 'Múnich', 'Monaco di Baviera'],
  'Cologne': ['Cologne', 'Köln', 'Colonia', 'Colonia'],
  'Venise': ['Venice', 'Venedig', 'Venecia', 'Venezia'],
  'Florence': ['Florence', 'Florenz', 'Florencia', 'Firenze'],
  'Naples': ['Naples', 'Neapel', 'Nápoles', 'Napoli'],
  'Rome': ['Rome', 'Rom', 'Roma', 'Roma'],
  'Milan': ['Milan', 'Mailand', 'Milán', 'Milano'],
  'Turin': ['Turin', 'Turin', 'Turín', 'Torino'],
  'Gênes': ['Genoa', 'Genua', 'Génova', 'Genova'],
  'Padoue': ['Padua', 'Padua', 'Padua', 'Padova'],
  'Bologne': ['Bologna', 'Bologna', 'Bolonia', 'Bologna'],
  'Barcelone': ['Barcelona', 'Barcelona', 'Barcelona', 'Barcellona'],
  'Séville': ['Seville', 'Sevilla', 'Sevilla', 'Siviglia'],
  'Saragosse': ['Zaragoza', 'Saragossa', 'Zaragoza', 'Saragozza'],
  'Varsovie': ['Warsaw', 'Warschau', 'Varsovia', 'Varsavia'],
  'Cracovie': ['Krakow', 'Krakau', 'Cracovia', 'Cracovia'],
  'Prague': ['Prague', 'Prag', 'Praga', 'Praga'],
  'Copenhague': ['Copenhagen', 'Kopenhagen', 'Copenhague', 'Copenaghen'],
  'Édimbourg': ['Edinburgh', 'Edinburgh', 'Edimburgo', 'Edimburgo'],
  'Francfort-sur-le-Main': ['Frankfurt am Main', 'Frankfurt am Main', 'Fráncfort del Meno', 'Francoforte sul Meno'],
  'Francfort': ['Frankfurt', 'Frankfurt', 'Fráncfort', 'Francoforte'],
  'Zurich': ['Zurich', 'Zürich', 'Zúrich', 'Zurigo'],
  'La Haye': ['The Hague', 'Den Haag', 'La Haya', "L'Aia"],
  'Anvers': ['Antwerp', 'Antwerpen', 'Amberes', 'Anversa'],
  'Gand': ['Ghent', 'Gent', 'Gante', 'Gand'],
  'Louvain': ['Leuven', 'Löwen', 'Lovaina', 'Lovanio'],
  'Bruges': ['Bruges', 'Brügge', 'Brujas', 'Bruges'],
  'Berne': ['Bern', 'Bern', 'Berna', 'Berna'],
  'Aix-la-Chapelle': ['Aachen', 'Aachen', 'Aquisgrán', 'Aquisgrana'],
  'Trèves': ['Trier', 'Trier', 'Tréveris', 'Treviri'],
  'Mayence': ['Mainz', 'Mainz', 'Maguncia', 'Magonza'],
  'Brême': ['Bremen', 'Bremen', 'Bremen', 'Brema'],
  'Hambourg': ['Hamburg', 'Hamburg', 'Hamburgo', 'Amburgo'],
  'Berlin': ['Berlin', 'Berlin', 'Berlín', 'Berlino'],
  'Dresde': ['Dresden', 'Dresden', 'Dresde', 'Dresda'],
  'Leipzig': ['Leipzig', 'Leipzig', 'Leipzig', 'Lipsia'],
  'Nuremberg': ['Nuremberg', 'Nürnberg', 'Núremberg', 'Norimberga'],
  'Fribourg-en-Brisgau': ['Freiburg im Breisgau', 'Freiburg im Breisgau', 'Friburgo de Brisgovia', 'Friburgo in Brisgovia'],
  'Athènes': ['Athens', 'Athen', 'Atenas', 'Atene'],
  'Thessalonique': ['Thessaloniki', 'Thessaloniki', 'Salónica', 'Salonicco'],
  'Moscou': ['Moscow', 'Moskau', 'Moscú', 'Mosca'],
  'Saint-Pétersbourg': ['Saint Petersburg', 'Sankt Petersburg', 'San Petersburgo', 'San Pietroburgo'],
  'Bucarest': ['Bucharest', 'Bukarest', 'Bucarest', 'Bucarest'],
  'Belgrade': ['Belgrade', 'Belgrad', 'Belgrado', 'Belgrado'],
  'Budapest': ['Budapest', 'Budapest', 'Budapest', 'Budapest'],
  'Stockholm': ['Stockholm', 'Stockholm', 'Estocolmo', 'Stoccolma'],
  'Helsinki': ['Helsinki', 'Helsinki', 'Helsinki', 'Helsinki'],
  'Oslo': ['Oslo', 'Oslo', 'Oslo', 'Oslo'],
  'Dublin': ['Dublin', 'Dublin', 'Dublín', 'Dublino'],
  'Cantorbéry': ['Canterbury', 'Canterbury', 'Canterbury', 'Canterbury'],
  'Douvres': ['Dover', 'Dover', 'Dover', 'Dover'],
  'Istanbul': ['Istanbul', 'Istanbul', 'Estambul', 'Istanbul'],
  'Le Caire': ['Cairo', 'Kairo', 'El Cairo', 'Il Cairo'],
  'Alger': ['Algiers', 'Algier', 'Argel', 'Algeri'],
  'Tunis': ['Tunis', 'Tunis', 'Túnez', 'Tunisi'],
  'Jérusalem': ['Jerusalem', 'Jerusalem', 'Jerusalén', 'Gerusalemme'],
  'Beyrouth': ['Beirut', 'Beirut', 'Beirut', 'Beirut'],
  'Pékin': ['Beijing', 'Peking', 'Pekín', 'Pechino'],
  'Nouvelle-Orléans': ['New Orleans', 'New Orleans', 'Nueva Orleans', 'New Orleans'],
  'La Nouvelle-Orléans': ['New Orleans', 'New Orleans', 'Nueva Orleans', 'New Orleans'],
  'Philadelphie': ['Philadelphia', 'Philadelphia', 'Filadelfia', 'Filadelfia'],
  'Mexico': ['Mexico City', 'Mexiko-Stadt', 'Ciudad de México', 'Città del Messico'],
  'Québec': ['Quebec City', 'Québec', 'Quebec', 'Québec'],
};
// « Vienne » seul est aussi une ville de France (Isère) : traduit seulement avec le pays (voir villeLangue).
const AMBIGUES: Record<string, { pays: string[]; noms: [string, string, string, string] }> = {
  vienne: { pays: ['autriche', 'austria', 'osterreich', 'at'], noms: ['Vienna', 'Wien', 'Viena', 'Vienna'] },
};
const INDEX = new Map(Object.entries(VILLES).map(([fr, noms]) => [cle(fr), noms]));
const RANG: Record<Exclude<Langue, 'fr'>, number> = { en: 0, de: 1, es: 2, it: 3 };

/** Nom d'une ville dans la langue affichée ; inchangé en français et pour une ville absente de la table.
 *  `pays` (facultatif) lève les ambiguïtés (« Vienne » en Autriche ou en Isère). */
export function villeLangue(ville: string, langue: string, pays = ''): string {
  if (!ville || langue === 'fr' || !(langue in RANG)) return ville;
  const k = cle(ville), r = RANG[langue as Exclude<Langue, 'fr'>];
  const amb = AMBIGUES[k];
  if (amb) return amb.pays.includes(cle(pays)) ? amb.noms[r] : ville;
  const noms = INDEX.get(k);
  return noms ? noms[r] : ville;
}

/** Même traduction dans un lieu écrit en toutes lettres (« Université de Lisbonne, Lisbonne ») : chaque partie séparée
 *  par une virgule qui est exactement un nom de ville de la table est remplacée ; le reste du texte ne bouge pas. */
export function lieuLangue(lieu: string, langue: string, pays = ''): string {
  if (!lieu || langue === 'fr' || !(langue in RANG)) return lieu;
  return lieu.split(',').map(partie => {
    const t = partie.trim();
    const v = villeLangue(t, langue, pays);
    return v === t ? partie : partie.replace(t, v);
  }).join(',');
}

/** K2 (02/12/2026) : clé de la ville d'un événement placé, la même côté serveur (groupe Lieux de la colonne) et sur chaque fiche
 *  (data-ville), pour que le filtre par ville se fasse dans le navigateur. Vide pour un événement en ligne ou sans lieu. */
export function cleVilleEvt(e: { ville?: string | null; lieu?: string | null; lat?: number | null; lon?: number | null; en_ligne?: boolean }) {
  if (e.en_ligne || e.lat == null || e.lon == null) return '';
  const nom = String(e.ville || String(e.lieu || '').split(',')[0] || '').trim();
  return nom.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
