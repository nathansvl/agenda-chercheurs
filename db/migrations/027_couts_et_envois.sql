-- 027 (30/11/2026) : coûts de l'IA, relecture des sources et collecte. Rejouable sans erreur, sans perte de données.
-- À appliquer AVANT de déployer la branche corr-collecte : etiqueter.ts, acces.ts et relire-sources.mjs lisent ces colonnes.

-- R11 : un événement que le modèle omet, ou dont le lot échoue, compte un essai ; après 3 essais il n'est plus repayé.
alter table app.evenements add column if not exists etiquetage_essais smallint not null default 0;
alter table app.evenements add column if not exists acces_essais smallint not null default 0;

-- R09 : texte de la page au moment de la dernière analyse RÉUSSIE par l'IA. Les lignes nouvelles se comptent par rapport
-- à lui, pour qu'une extraction ou une relecture ratée renvoie ses lignes au passage suivant.
-- R24 : motif de désactivation d'une source (interdite par robots.txt, illisible 5 fois de suite).
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'app' and table_name = 'sources' and column_name = 'texte_analyse') then
    alter table app.sources add column texte_analyse text not null default '';
    -- Point de départ : les pages déjà analysées le sont jusqu'à leur dernier texte lu (ce que supposait l'ancien code).
    update app.sources set texte_analyse = texte where analysee_le is not null;
  end if;
end $$;
alter table app.sources add column if not exists motif text not null default '';

-- R03 : le plafond mensuel commun relit les dépenses du mois avant chaque appel.
create index if not exists depenses_ia_le on app.depenses_ia (le);

-- Droits : role_collecte écrit déjà evenements et sources (002, 014) et lit et écrit depenses_ia (019) ; rien à ajouter.
-- Le mail de la semaine (role_envoi) n'écrit dans envois qu'après un envoi réussi (R08), avec les droits de 006.
