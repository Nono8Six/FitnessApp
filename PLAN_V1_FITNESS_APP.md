# FitnessApp — Objectifs et suivi avec le coach

Plan de travail actif au 1er décembre 2026. Chaque profil définit ce qu’il veut accomplir. Le coach prépare les séances et ajuste le programme au fil des bilans. L’application montre la progression vers le repère choisi et la prochaine action.

## 1. Définir l’objectif et le point de départ

**Livré sur `main`.** Depuis Aujourd’hui, Planning ou le Coach, la personne décrit son objectif avec ses mots. Le coach tient compte des bilans, demande une précision si nécessaire et propose un repère. La proposition montre la cible, la période, les séances incluses et l’échéance lorsqu’elle est connue. **En discuter** permet de la corriger. **Valider cet objectif** enregistre l’objectif du profil directement dans le chat. **Préparer mon programme** ouvre ensuite le choix des créneaux. Aujourd’hui affiche la progression. La saisie manuelle reste disponible.

| Exemple d’objectif | Repère à confirmer |
|---|---|
| Trouver un rythme régulier | Trois séances réalisées par semaine |
| Courir 30 minutes en continu | Durée de course continue observée |
| Finir un 10 km fin mars 2027 | Étapes datées et repère choisi selon le niveau de départ |
| Retrouver le plaisir de bouger | Régularité des séances et évolution du ressenti déclaré |

Parcours vérifié le 1er décembre 2026 dans Chrome sur PC et à 390 px. Avec ChatGPT connecté, le coach a proposé le suivi de la plus longue sortie pour un 10 km, intégré une date précisée dans un second message et retrouvé l’objectif validé dans une nouvelle conversation.

Pour préparer les séances, le coach s’appuie sur les bilans récents, le niveau déclaré, les jours disponibles, la durée maximale et le lieu d’entraînement. Il demande une précision quand elle peut changer le programme. Le poids reste facultatif et sert aux estimations caloriques. Demander une autre donnée personnelle uniquement si son utilité pour l’objectif est claire.

## 2. Préparer et ajuster les semaines

**Livré sur `main`.** Pour un objectif daté, le coach propose les étapes et les séances jusqu’à l’échéance, dans la limite de 52 semaines par proposition. Sans date, il prépare quatre semaines. On peut aussi choisir une seule semaine. Chaque séance précise son jour, son but, sa durée, son lieu et l’effort prévu. Avant de valider, la personne peut la déplacer sur un autre créneau de la même semaine ou l’écarter. Les séances validées apparaissent dans Aujourd’hui et dans les vues **Semaine** et **Mois** du Planning.

Après un bilan, un nouveau ressenti ou un créneau manqué, **Revoir la suite avec le coach** ouvre la révision du programme. Une sortie dehors peut être renseignée avec sa durée réelle, sa distance et son ressenti. Le chat retrouve la précision donnée dans le Planning, par exemple la raison d’un arrêt, et peut relire les passages exacts d’une proposition encore en attente. Le coach explique pourquoi il propose de maintenir ou d’ajuster les prochaines séances. La personne confirme avant la mise à jour. Les séances passées, écourtées ou en cours et leurs bilans sont conservés.

Vérifié le 1er décembre 2026 avec ChatGPT connecté sur un profil temporaire. Pour un 10 km le 28 mars, le coach a proposé 34 séances en cinq étapes. Après une sortie déclarée de 8 minutes sur les 25 prévues, avec un effort de 8/10, il a proposé de remplacer la sortie suivante de 30 minutes par 12 minutes de marche. Les 33 séances à venir ont été validées et le bilan initial conservé. Le parcours de validation et de révision a également été vérifié dans Chrome.

Le coach distingue finir la distance, courir en continu et viser un chrono. Il reçoit les quatre dernières semaines complètes et la semaine en cours, les durées réellement effectuées, les sorties écourtées et les ressentis disponibles. Chaque étape indique à quoi reconnaître que l’on peut progresser. Chaque séance explique son rôle et comment adapter l’effort. Le Planning permet de lire les passages et récupérations dehors et les blocs sur tapis avant la validation. Le serveur vérifie leur durée. [Études et décisions de préparation](docs/PREPARATION_COURSE_A_PIED.md)

Le 1er décembre, sur deux profils temporaires avec ChatGPT connecté, le premier 10 km en marche-course a donné deux sorties de 18 min. Après 11 min déclarées à 8/10, le coach a proposé 12 min de marche pour la sortie suivante. Avec trois sorties hebdomadaires et un 5 km en 26 min déclarés, le programme vers 55 min au 10 km a donné 51 séances en cinq étapes, dont 3 × 6 min puis 3 × 8 min sous condition et un allègement final. Une demande de côte sur tapis a repris quatre montées de 1 min à 3 % déjà tolérées selon le profil. La proposition et son déroulé ont été relus dans Chrome sur PC et à 390 px. L’essai a porté sur la génération et le suivi du programme.

## 3. Afficher les progrès à partir des bilans

Aujourd’hui et le coach présentent le résultat du repère confirmé et les séances retenues sur sa période.

1. **Bilans visibles dans le Planning — livré sur `main`.** En Semaine et en Mois, les séances réalisées apparaissent à leur date locale, même sans programme accepté. Un bilan rattaché à une séance programmée le même jour apparaît une seule fois. Chaque bilan du jour peut être ouvert séparément. Le calendrier suit le profil affiché et le mode réel ou simulé.
2. **Calcul du repère confirmé — livré sur `main`.** Dans **Mon objectif**, la personne confirme la mesure, la cible, la période et l’inclusion des séances écourtées ou hors programme. Les anciens repères conservent leur texte. Le serveur calcule la semaine civile et le mois à partir des bilans du profil et des sorties déclarées dans le mode actif. Il distingue séances, durée active, distance cumulée, plus longue distance et plus long passage à une vitesse mesurée. Pour un repère qualitatif, il restitue les séances et ressentis datés. Le coach reçoit l’objectif, les résultats et l’historique des séances prévues et effectuées. Quand cet historique est volumineux, le chat reçoit un index de tous les mois et peut consulter chacun en détail.
3. **Afficher le résultat et ses sources — livré sur `main`.** Dans Aujourd’hui, **Mon objectif** affiche la semaine ou le mois du repère confirmé, le résultat et la prochaine séance programmée. Chaque séance retenue ouvre son bilan ou, pour une sortie déclarée, son jour dans le Planning. Les ressentis sont datés et les mesures manquantes ou partielles sont signalées. Le coach utilise le même calcul et peut citer les sources actuelles et anciennes.
4. **Vérifier le parcours sur téléphone et PC.** Garder les actions et les informations essentielles lisibles dans les composants existants. Prévoir une première utilisation sans bilan, des mesures partielles et un chargement en échec avec possibilité de réessayer. [Référence d’interface](DESIGN.md) Revue du 1er décembre 2026 dans Chrome sur PC et aux largeurs téléphone. Séance de vingt blocs, historique, objectif en cours et reprise après coupure réseau vérifiés. [Détail des contrôles](docs/design/REVUE_COMPOSANTS.md)

### Critères de livraison

- [x] Avec deux séances valides sur un objectif de trois séances par semaine, Aujourd’hui et le coach indiquent deux sur trois. Les totaux semaine et mois sont vérifiés autour d’un changement de période. Parcours vérifié dans Chrome avec un transport de test pour le coach.
- [x] Une séance écourtée ou hors programme contribue selon le repère confirmé. Une séance manquée reste visible au planning. Les séances simulées restent séparées des résultats réels.
- [x] Pour la course en continu, afficher une durée seulement quand les mesures établissent la continuité. Si un bilan est incomplet, expliquer ce qui manque. Une estimation du temps couru n’est jamais présentée comme une mesure.
- [x] Une séance difficile ou manquée mène à une proposition expliquée, vérifiable dans le planning, avec confirmation avant modification.
- [x] Deux profils préparant le même 10 km avec des séances et durées distinctes retrouvent chacun leur planning, leur bilan et leur progression. Vérification avec propositions de coach déterministes et changement de profil dans Chrome.

## 4. Améliorations après audit

- Dans **Séances**, la bibliothèque personnelle s’ouvre en premier. La séance libre choisie, les commandes de gestion et le catalogue ont des accès distincts. La recherche accepte les noms sans accents. La fiche donne accès aux versions et l’éditeur mobile permet de passer directement des blocs à l’aperçu.
- Dans l’éditeur, le « + » insère un bloc entre deux lignes de la séance ou une étape entre deux lignes d’une répétition. On peut aussi dupliquer un bloc, réunir des étapes existantes en répétition et les dissocier. Les poignées du déroulé déplacent un bloc dans une répétition, entre deux répétitions ou vers la séance. Un cycle entier peut aussi changer de place. Le dernier déplacement peut être annulé. Les consignes et les saisies du brouillon suivent leur étape. Sur téléphone, chaque répétition peut être repliée sur une ligne avec le nombre de tours et la durée cumulée, puis dépliée pour modifier ses étapes et ajuster ses tours directement avec « − » et « + ». Toucher le nombre entre les boutons permet aussi de saisir les tours au clavier. Le maximum dépend des étapes du cycle et des autres blocs de la séance, dans la limite de 120 segments. Sur grand écran, la vitesse, la pente et la durée sont alignées en colonnes. L’aperçu regroupe les mesures et le graphique interactif de la séance. Le nom, l’objectif et le niveau sont directement modifiables depuis la composition.
- Synchronisation sortante Foulée retirée, données existantes conservées. Brouillons de séance repris par profil et version. L’accueil distingue une sélection libre d’une séance prévue. Un changement de profil depuis un bilan ouvre son historique.

- Le Planning permet de déclarer une sortie dehors et de la rattacher à un créneau du même jour. Le bilan de cinq semaines relie les durées, distances et ressentis aux séances sources. Avant validation du programme, la comparaison indique les changements et regroupe les séances conservées.
- Le bilan écourté compare durée active et durée prévue. Il ouvre la discussion sur la séance ou la révision du programme accepté. Les courbes sont adaptées à la largeur, les mesures détaillées et le journal se chargent à la demande. Les métriques des bilans clôturés sont réutilisées par le coach.
- L’outil Windows **Sauvegardes Fitness.cmd** copie la base du mode choisi et permet de restaurer un fichier vérifié, serveur arrêté. Une copie préalable protège les données remplacées.

## 5. Revue du 12 décembre 2026

- [x] Conserver la continuité d’un passage mesuré lorsque deux blocs se rejoignent au même instant. Distinguer une distance partielle même si le compteur reste actif pendant la décélération. Préserver les changements de cible dans la courbe compacte du bilan.
- [x] Charger en une requête les versions de séance prévues pour la semaine, en respectant le profil et la version acceptée.
- [x] Reconnaître les limites exprimées après la valeur (« 5,5 km/h au maximum », « 2 % max », « 150 kcal minimum »). Vérifier de nouveau les limites et restrictions en attente à la validation, même après un renommage ou un regroupement en répétitions à déroulé identique. Une modification manuelle du déroulé reste une décision de l’utilisateur.
- [x] Séparer les brouillons du coach par profil, conversation et demande dans l’onglet. Proposer les fonctions disponibles hors ligne et l’accès local aux réglages. Écarter les lectures périmées après changement de conversation.
- [x] Afficher les petites distances en mètres et les fourchettes de calories dans les comparaisons. Afficher l’état réel de la séance du jour, actualiser le planning au changement de jour et indiquer les valeurs à corriger pour une sortie dehors.

**Plan général archivé.** Les autres briques de FitnessApp restent consultables dans le [plan V1 général du 27 novembre](https://github.com/Nono8Six/FitnessApp/blob/4804a3e923ff6568bea9502f88e34e88f28eef97/PLAN_V1_FITNESS_APP.md).
