# Agenda des chercheurs (nom provisoire)

Les séminaires, colloques, soutenances, appels et rencontres qui comptent pour une recherche, triés par sujet,
par personnes suivies et par temps de trajet, avec des ponts entre disciplines. Gratuit, sans publicité, sans pistage.

Le code est public pour que chacun puisse vérifier ce que dit la page « Qui est derrière, et tes données ».

## Comment c'est fait
- Astro (rendu serveur) sur Vercel, région Francfort ; base Postgres Neon à Francfort.
- Connexion par lien unique reçu par mail (Better Auth), sans mot de passe.
- Quatre rôles de base de données, aucun ne contourne les règles par ligne :
  `role_auth` (connexion), `role_app` (le site : chaque personne ne voit que ses lignes),
  `role_collecte` (écrit les événements, ne voit aucune donnée personnelle), `role_envoi` (le mail du lundi).
- Collecte : sources structurées lues sans IA (Calenda, sous licence CC0), puis recherche complémentaire.
- Tests : `tests/cloisonnement.test.mjs` (aucune lecture ni écriture croisée), `tests/parcours.py` (parcours complet).

## Lancer en local
`npm ci`, un fichier `.env.local` (voir les noms de variables dans `src/lib/db.ts`, `src/lib/auth.ts`, `src/lib/mail.ts`),
`node --env-file=.env.local db/migrer.mjs`, puis `npx astro dev`.
