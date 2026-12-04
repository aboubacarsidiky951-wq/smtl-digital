# SMTL Digital en ligne

Plateforme prête à installer : serveur, base de données, connexion par comptes, applications installables sur téléphone, page de maintenance pour plusieurs entreprises.

**Important : ce dossier n'est pas encore en ligne.** Il devient une vraie application quand on l'installe chez un hébergeur (étapes ci-dessous). La base de données est créée à ce moment-là, chez l'hébergeur.

## Qui fait quoi
1. **Vous (maintenance)** : page `/maintenance.html`. Vous créez une entreprise cliente ; la plateforme génère le premier code de sa direction. Vous ne voyez jamais les données de l'entreprise.
2. **La direction de l'entreprise** : se connecte avec son code. L'écran « Mise en route » la guide : lignes et tarifs, guichets, camions, chauffeurs, stations de carburant, départements, départs, comptes du personnel. Les données démarrent **vides** (aucune fausse information).
3. **Le personnel** : chacun a son code (créé uniquement par la direction) et ne voit que son application (finance, comptabilité, magasin, garage, guichet, bagagiste, contrôleur, chauffeur, logistique, RH, secrétariat, pompiste, sécurité).
Chaque entreprise a ses données séparées des autres.

## Où sont les données
Dans la base de données de l'hébergeur (PostgreSQL), reliée au serveur par la variable `DATABASE_URL`. En essai local, c'est un simple fichier `smtl.db`.

## Mettre en ligne avec Render
1. Créer un dépôt GitHub et y envoyer le contenu de ce dossier.
2. Sur render.com : New > Blueprint > choisir le dépôt. Le fichier `render.yaml` crée le serveur **et** la base PostgreSQL.
3. Renseigner `MAINTENANCE_CODE` (au moins 12 caractères) : c'est **votre** code de maintenance.
4. Render donne une adresse (par exemple `https://smtl-digital.onrender.com`). Ouvrir l'adresse, saisir le code de maintenance : vous arrivez sur la page de maintenance.
5. Créer l'entreprise, noter le code de la direction, puis se déconnecter et se connecter avec ce code.
Pour un usage réel : passer serveur et base en offre payante (la base gratuite expire) et ajouter un nom de domaine.

## Installer l'application sur un téléphone
Ouvrir l'adresse dans Chrome, se connecter, puis bouton « Installer l'application » (ou menu Chrome > Installer). Une icône propre à son métier apparaît sur l'écran d'accueil.

## Essai sur un ordinateur (Node 22 ou plus)
```
npm install
MAINTENANCE_CODE=MNT-CHOISIS-UN-CODE SESSION_SECRET=une-longue-phrase node server.js
```
Puis http://localhost:3000. Sans `MAINTENANCE_CODE`, un code est généré et affiché une fois dans le terminal. Définir toujours `SESSION_SECRET` (même valeur à chaque démarrage).

## Site public des voyageurs (sans compte)
Chaque entreprise a sa page publique : `https://votre-adresse/v/<adresse-de-l-entreprise>` (par exemple `/v/smtl`). Le voyageur choisit son trajet, sa date, son départ et son siège, saisit son nom et son téléphone, et reçoit un billet avec code QR. Il peut l'envoyer sur WhatsApp (à lui-même ou à un proche), copier le lien, ou le retrouver avec son code. Le paiement se fait **au guichet** avant le départ : l'agent ouvre « Réservations en ligne », cherche le code et appuie sur « Encaisser » ; le billet devient valide. Une réservation non payée est libérée après 6 heures. Les prix et les départs viennent de ce que la direction a saisi (lignes et tarifs, départs programmés).
Le paiement mobile (Orange Money, Moov, Wave) n'est pas encore branché : le paquet de paiement livré séparément s'y raccorde plus tard.
Sécurité : numéros masqués sur la page du billet, 8 réservations par heure et par appareil, 3 réservations en attente par numéro.

### Application installable pour les voyageurs
Sur la page publique, le bouton « Installer l'application » ajoute « SMTL Voyageurs » à l'écran d'accueil (sans Play Store). Pour une fiche sur le Play Store, il faut ensuite emballer ce site (compte développeur Google, environ 25 dollars une seule fois).

### Apparaître sur Google
1. Le site fournit déjà : titre et description adaptés, `sitemap.xml`, `robots.txt`, aperçu pour WhatsApp et les réseaux.
2. Sur https://search.google.com/search-console , ajouter la propriété « Préfixe d'URL » avec l'adresse du site. Choisir la vérification par **balise HTML**, copier seulement le contenu de `content="..."`, et le placer dans la variable `GOOGLE_VERIFICATION` sur Render (Environment). Revenir à Search Console et appuyer sur Vérifier.
3. Dans « Sitemaps », envoyer `sitemap.xml`. Demander l'indexation de la page `/v/smtl`.
4. Google met de quelques jours à quelques semaines pour afficher la page ; personne ne peut garantir une position. Un nom de domaine à soi (par exemple smtl-voyageurs.com) aide beaucoup.

## Droits par métier (appliqués par le serveur)
Le serveur n'accepte une modification que si le métier y a droit (tableau dans `rights.js`). Toute tentative refusée est inscrite au journal. Si deux personnes modifient la même famille en même temps (deux guichets), les actions sont fusionnées sans perte.

## Limites actuelles
- Tout compte connecté peut lire les données de son entreprise ; seule l'écriture est limitée par métier.
- Les voyageurs (public) n'ont pas encore d'espace en ligne sans compte : la vente publique demande un accès ouvert et le paiement mobile réel.
- GPS, caméras, Orange Money et Moov restent simulés tant que les vrais services ne sont pas branchés.
- Aucun SMS.
- Testé avec SQLite ; le branchement PostgreSQL est écrit mais non testé ici.

## Régénérer l'application après modification
`python3 build.py source/smtl-digital.html` (Python et Playwright requis).
