# TourLink

Plateforme commune à plusieurs agences de voyages : chaque agence charge **sa** rooming list, **sa** liste APIS et **ses** inscriptions aux excursions, dans **son** format (Word, Excel, CSV, PDF, scan). TourLink lit les fichiers, rapproche les voyageurs et ressort des documents **fusionnés dans un format unique**, par dossier de voyage. Fini la double saisie.

## Fonctionnalités

| | |
|---|---|
| **Dossiers de voyage** | Créés par les agences *master* : destination, référence, dates, nombre de places (illimité si non renseigné : « X / ∞ »), agences participantes, statut. |
| **Rooming list** | Import par agence, par glisser-déposer ou sélection du fichier (le fichier reçu écrase les chambres de l'agence) ; ville de départ choisie dans la fenêtre d'import ; saisie manuelle des chambres ; état de vente (confirmé / request / option) ; tour leader. |
| **APIS** | Import par agence, rapprochement automatique avec les voyageurs déjà présents (« BROCHER Jean-Jacques » = « BROCHER JEAN JACQUES »), contrôle de complétude et de validité des pièces (6 mois après le retour). |
| **Excursions** | Créées par les masters ; chaque agence inscrit ses clients à la main ou en important sa liste. |
| **Exports fusionnés** | Rooming list **Word / PDF / Excel** (code couleur par agence, légende, colonne « Départ » automatique) ; APIS **Excel / CSV / PDF** ; excursions **une par une ou toutes** (un onglet ou une page par excursion). |
| **Droits** | Super-admin, agences master, agences partenaires ; administrateurs et utilisateurs par agence. Une agence partenaire ne voit que ses clients et le remplissage global du voyage (X / max). |
| **Historique** | Chaque import est tracé (fichier, agence, utilisateur, ajouts / mises à jour / suppressions, alertes). |
| **Interface** | Next.js + Tailwind, thème clair / sombre (suit le système par défaut, bascule dans la barre de menu). |

### Rôles

| Action | Super-admin | Agence master | Agence partenaire |
|---|:-:|:-:|:-:|
| Gérer les agences | ✓ | | |
| Gérer les utilisateurs | toutes | admin : son agence | admin : son agence |
| Créer / modifier un dossier, ses agences, ses excursions | ✓ | ✓ | |
| Voir les dossiers | tous | tous | ceux où elle participe |
| Voir les voyageurs | tous | tous | les siens + total du voyage |
| Importer un fichier | au nom de l'agence choisie | en son nom | en son nom |
| Saisir à la main (voyageur, chambre) | pour l'agence choisie | rattaché à son agence | rattaché à son agence |
| Modifier / supprimer des lignes | toutes | toutes | les siennes |
| Gérer les inscriptions aux excursions | toutes | toutes | les siennes |
| Exports | fusionnés | fusionnés | ses propres données |

## Architecture

- **Next.js 16 (App Router) + Tailwind CSS 4**, TypeScript, actions serveur et routes d'API dans la même application.
- **PostgreSQL** via **Drizzle ORM** (`postgres.js`). Base locale ou externe (Neon, Supabase, RDS…), compatible avec les poolers en mode transaction. Index sur `(trip_id, agency_id)` et sur la clé de rapprochement ; listes paginées.
- **Lecture des fichiers** (`src/lib/parsing`) :
  1. *Extraction* : Word (XML du .docx, tableaux et paragraphes dans l'ordre), Excel (`exceljs`), CSV (UTF-8 ou Windows-1252, séparateur détecté), PDF (`pdf.js` avec positions : lignes et colonnes reconstruites, cellules sur plusieurs lignes).
  2. *Heuristiques* : sections Single / Double / Twin, une ligne = une chambre, civilités, séparateurs (« , », « et », « avec », « + », « | »), dates de naissance sur la ligne suivante, totaux annoncés pour contrôle, reconnaissance des en-têtes de colonnes (une centaine de synonymes : « DT NAISS », « N° CNI OU PPT », « Nom JF »…).
  3. *OCR gratuit* pour les PDF scannés et les photos : Tesseract (WebAssembly, modèle français embarqué, aucun service externe). Pages rendues à 180 dpi, photos débruitées ; les mots reconnus repassent par les mêmes lecteurs que le texte d'un PDF natif. Tolérant aux erreurs de lecture : en-têtes mal orthographiés, colonnes dont l'en-tête a disparu (déduites de leur contenu : dates, n° de pièce, sexe), confusions courantes dans les n° de passeport français (Z/2, O/0…). Environ 1 à 2 s par page.
  4. *Lecture IA* (facultative, Claude) : dernier recours si une clé est configurée et que les étapes précédentes n'ont pas trouvé tout le monde, ou à la demande.
  5. *Aperçu modifiable* avant écriture : nouveaux, mises à jour, suppressions, alertes (ex. genre incohérent avec la civilité).
- **Rapprochement** (`src/lib/import/plan.ts`) : nom + prénom normalisés (accents, tirets, ordre des mots), puis nom partiel avec candidat unique, puis nom + date de naissance. Transaction unique et verrou par dossier à l'écriture.
- **Exports** (`src/lib/export`) : un modèle commun, puis `docx` (Word), `pdfmake` (PDF, polices standard : quelques millisecondes), `exceljs` (Excel).
- **Authentification** : sessions en base (jeton aléatoire, seul son SHA-256 est stocké), cookie `httpOnly`, mots de passe `bcrypt`. Contrôle des droits à chaque page, action et route.

Sur les fichiers d'exemple fournis (4 rooming lists, 4 APIS, 1 excursion, 4 formats différents), les 9 fichiers sont lus sans IA, chacun en 15 à 350 ms, et les documents fusionnés produits correspondent aux modèles attendus (APIS fusionné identique case par case au modèle). Les mêmes documents scannés en image sont relus par l'OCR en 1 à 2 s par page, avec le même résultat.

## Démarrage

Prérequis : Node.js 20+, PostgreSQL 14+ (ou Docker).

```bash
cp .env.example .env.local          # puis renseigner les variables
docker compose up -d db             # ou utilisez votre propre PostgreSQL (DATABASE_URL)
npm install
npm run db:migrate                  # crée les tables
npm run db:seed                     # crée le super-administrateur (SEED_SUPERADMIN_*)
npm run dev                         # http://localhost:3000
```

`npm run db:seed -- --demo` ajoute en plus 4 agences de démonstration (2 master, 2 partenaires) avec les comptes `admin@<agence>.demo` et `agent@<agence>.demo` (mot de passe : `SEED_DEMO_PASSWORD`, par défaut `Demo-TourLink-2026`). À ne pas utiliser en production.

### Variables d'environnement

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Connexion PostgreSQL. |
| `DATABASE_POOL_SIZE` | Taille du pool (défaut 10). |
| `SEED_SUPERADMIN_EMAIL` / `SEED_SUPERADMIN_PASSWORD` | Compte super-admin créé par `db:seed`. |
| `ANTHROPIC_API_KEY` | Active la lecture IA en dernier recours. Facultatif : les scans et photos sont déjà lus par l'OCR gratuit. |
| `ANTHROPIC_MODEL` | Modèle utilisé pour la lecture IA (défaut `claude-opus-5-5`). |
| `MAX_UPLOAD_MB` | Taille maximale d'un fichier importé (défaut 4, imposé par Vercel). |

### Scripts

| Commande | |
|---|---|
| `npm run dev` / `build` / `start` | Développement, build et serveur de production. |
| `npm test` | Tests (normalisation, lecture, rapprochement, exports). |
| `npm run typecheck` / `lint` | Vérifications TypeScript et ESLint. |
| `npm run db:generate` | Génère une migration après modification de `src/db/schema.ts`. |
| `npm run db:migrate` / `db:seed` / `db:studio` | Migrations, données initiales, explorateur de base. |

## Déploiement (Vercel) et environnements dev / prod

Deux environnements, chacun avec **sa propre base** :

| | Branche Git | Vercel | Base |
|---|---|---|---|
| **Production** | `main` | environnement *Production* (votre domaine) | base de production |
| **Développement / recette** | `develop` | environnement *Preview* de la branche `develop` (URL fixe, ex. `dev.votre-domaine.fr`) | base de développement (branche Neon) |

Les autres branches et les pull requests obtiennent aussi une URL de prévisualisation sur la base de développement.

Mise en place, une seule fois :
1. Importer le dépôt dans Vercel (framework Next.js détecté ; `vercel.json` est déjà fourni).
2. **Storage → Neon** (Vercel Marketplace) : créer la base de production **en région Francfort (`aws-eu-central-1`)**, puis une branche Neon pour le développement. Les fonctions Vercel tournent aussi à Francfort (`regions: ["fra1"]` dans `vercel.json`) : latence minimale et données (passeports) hébergées dans l'UE.
3. **Settings → Environment Variables** :
   - `DATABASE_URL` : URL *pooled* de la base de prod, cochée **Production** seulement ; URL de la branche de dev, cochée **Preview** ;
   - `ANTHROPIC_API_KEY` (et `ANTHROPIC_MODEL` si besoin) : Production et Preview ;
   - `MAX_UPLOAD_MB=4`.
4. **Settings → Domains** : votre domaine sur `main`, un sous-domaine (ex. `dev.`) rattaché à la branche `develop`.
5. Créer le super-administrateur de chaque base, depuis votre poste :
   `DATABASE_URL=<url> SEED_SUPERADMIN_EMAIL=... SEED_SUPERADMIN_PASSWORD=... npm run db:seed`

Ensuite, chaque `git push` déploie automatiquement, et **les migrations s'appliquent à la base de l'environnement concerné avant le build** (`vercel.json` : `npm run db:migrate && npm run build`). Circuit conseillé : développer sur `develop` (ou des branches de fonctionnalité fusionnées dans `develop`), valider sur l'URL de dev, puis fusionner `develop` dans `main` pour mettre en production.

Contraintes Vercel prises en compte :
- requêtes limitées à 4,5 Mo : import limité à 4 Mo par fichier (message explicite au-delà) ;
- la route d'analyse dispose de 300 s (lecture IA des gros documents) ;
- cookies de session `secure` en production (HTTPS fourni par Vercel).

## Arborescence

```
src/
  app/                     pages (connexion, dossiers, administration) et routes d'API (import, export)
  components/              interface (dossier, fenêtres d'import, administration, thème)
  db/                      schéma Drizzle et connexion
  lib/
    auth/                  sessions, mots de passe, droits
    actions/               actions serveur (dossiers, voyageurs, chambres, excursions, administration)
    parsing/               extraction et lecture des fichiers d'agence (+ lecture IA)
    import/                rapprochement et écriture des imports
    export/                modèles et générateurs Word / PDF / Excel / CSV
drizzle/                   migrations SQL
scripts/                   migration et données initiales
tests/                     tests automatisés (données fictives)
```

## Ajouter un nouveau format d'agence

Dans la plupart des cas, rien à faire : les en-têtes de colonnes et les mises en page « une ligne par chambre » sont reconnus automatiquement. Si une agence utilise un intitulé inconnu, ajoutez-le aux synonymes de `HEADER_RULES` (`src/lib/parsing/tabular.ts`) et un test dans `tests/heuristics.test.ts`. Pour les formats vraiment atypiques, la lecture IA prend le relais.

## Limites connues

- Les anciens formats binaires `.doc` et `.xls` ne sont pas lus : enregistrez-les en `.docx` / `.xlsx` (ou PDF).
- OCR : l'écriture manuscrite n'est pas lue ; les photos doivent être nettes et à peu près droites (un scan à 300 dpi donne les meilleurs résultats). Les valeurs lues par OCR sont à vérifier dans l'aperçu.
- Les fichiers d'origine ne sont pas conservés : seules les données extraites et l'historique des imports sont stockés.
- Fichiers limités à 4 Mo par import (limite de Vercel).
