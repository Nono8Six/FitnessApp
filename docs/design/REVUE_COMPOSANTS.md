# Revue des composants de FitnessApp

1er décembre 2026. La revue couvre les 140 composants React identifiés dans l’application web, son lanceur et le fournisseur d’état de la séance. Chaque ligne donne la décision pour un composant et renvoie à son fichier. Les vérifications interactives portent sur les parcours décrits ci-dessous. Les actions de suppression de données, les transferts de santé et les commandes matérielles ont été examinés dans le code.

## Parcours vérifiés

| Situation | Constat et résultat dans Chrome |
| --- | --- |
| Préparer une séance | Sur PC, les deux actions, les quatre mesures et le profil de la prochaine séance tiennent dans le même panneau. À 320 px, le graphique débordait de la grille. Après correction, la largeur du contenu égale celle de la page, y compris avec la barre de défilement. |
| Choisir et créer | Dans Mes séances, une recherche sans résultat, son effacement, la navigation au clavier et la création fonctionnent. Dans le menu, la frappe par initiale sélectionne Nouvelle séance. Ouvrir la feuille d’import puis appuyer sur Échap rend le focus à Créer une séance. |
| Lire et modifier | Sur une séance de vingt segments, les flèches déplacent la sélection dans le graphique. Dans l’éditeur, les consignes se lisent bloc replié. Ouvrir un autre bloc révèle ses champs et les commandes de déplacement. |
| Suivre un objectif | Ouverture de Mon objectif sur données réelles. Dans une base temporaire en simulation, une séance réalisée sur trois visées affiche un tiers d’anneau, « 1 séance sur 3 », la période et le lien vers la séance retenue. |
| Retrouver un résultat | Les vues semaine et mois, deux bilans du même jour et leurs liens ont été parcourus. À 390 px, les titres longs occupent la largeur de la ligne. Le détail reste accessible par la ligne entière. |
| Courir en simulation | Graphique, Données, Ajuster, Blocs, Historique et Tapis ont été consultés. Portrait 390 × 844 et paysage 740 × 360 contrôlés. Le parcours va jusqu’à l’arrêt confirmé et au bilan du simulateur. |
| Reprendre après une coupure | Sur la base temporaire, la coupure du réseau de l’onglet affiche « Serveur du PC injoignable ». Après rétablissement, Réessayer recharge la liste de bilans et son contenu. |
| Utiliser le coach et les réglages | Parcours d’une conversation existante, des comparaisons de propositions, de la mémoire, des réglages et de la feuille RUN500. Aucun message envoyé au coach pour cette revue. |

Les contrôles automatiques réalisés dans Chrome couvrent les règles WCAG 2 A/AA, WCAG 2.1 A/AA et les bonnes pratiques proposées par axe-core. Ils ont notamment signalé la hiérarchie des titres, le nom accessible du profil, le balisage des comparaisons et le contraste du badge du coach. Le clavier, le retour du focus, les états vides et la largeur réelle ont aussi été contrôlés manuellement. Safari iOS, les lecteurs d’écran sur matériel, le compagnon Android et la lecture pendant une course physique restent hors des essais de cette revue. [axe-core](https://github.com/dequelabs/axe-core)

## Bibliothèques comparées

| Solution | Apport pour FitnessApp | Mesure ou décision |
| --- | --- | --- |
| [Radix Dropdown Menu](https://www.radix-ui.com/primitives/docs/components/dropdown-menu) 2.2.1 | Flèches, frappe par initiale, options cochées, restitution du focus et placement en bord de fenêtre. Le portail accepte le dialogue actif comme conteneur. | **30 825 octets gzip.** Retenu pour les menus d’action et de filtre. |
| [React Aria Components](https://react-aria.adobe.com/Menu) 1.22.1 | Modèle de collection et de sélection, prise en charge du clavier et des interactions tactiles. Convient aux applications qui unifient plusieurs familles de contrôles. | **51 584 octets gzip.** Les contrôles existants couvrent déjà les autres besoins observés. |
| [Base UI Menu](https://base-ui.com/react/components/menu) 1.9.0 | Contrôle détaillé du positionnement, du portail et des groupes d’options. Compatible avec des styles propres à l’application. | **61 706 octets gzip.** Le contrôle supplémentaire du positionnement apporte peu aux menus actuels. |
| [Floating UI](https://floating-ui.com/docs/uselistnavigation) | Briques de placement et de navigation. Le montage des rôles, de la sélection, du clavier et du focus incomberait au projet. | Écarté comme dépendance directe pour ces menus. |
| [Dialogue HTML](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-dialog-element) | Gestion native du premier plan, de l’arrière-plan inactif et d’Échap. La feuille conserve son apparence mobile ou PC. | Retenu pour les feuilles. Vérification du passage menu → feuille → déclencheur dans Chrome. |
| [DayPicker](https://daypicker.dev/guides/accessibility) et [FullCalendar](https://fullcalendar.io/docs/accessibility) | DayPicker fournit déjà les jours, le focus et la navigation au clavier. Les vues horaires et la manipulation d’événements de FullCalendar visent un calendrier plus complexe. | DayPicker conservé. Le besoin propre au produit est d’ouvrir les activités d’une date. |
| [Recharts](https://github.com/recharts/recharts/blob/main/storybook/stories/API/Accessibility.mdx) et [Apache ECharts](https://echarts.apache.org/handbook/en/best-practices/canvas-vs-svg/) | Recharts offre une couche d’accessibilité et une composition en SVG. ECharts propose Canvas ou SVG. Leur adoption demanderait de réimplémenter la lecture liée vitesse/pente, les interruptions et les consignes. | Conserver les graphiques SVG existants et leur alternative en liste. Le débordement constaté venait de la grille CSS. |

**Calendriers et graphiques.** Quatre autres assemblages isolent ces deux usages. Pour le calendrier, le test inclut la grille mensuelle et la traduction française. Pour les courbes, il inclut barres, ligne, axes et infobulle. Recharts utilise son conteneur adaptatif et ECharts son moteur SVG modulaire.

| Usage | Bibliothèque et version | Octets gzip |
| --- | --- | ---: |
| Mois | DayPicker 10.0.2 | 22 832 |
| Mois | FullCalendar React + DayGrid 7.1.5 | 80 293 |
| Courbes | Recharts 3.11.3 | 135 765 |
| Courbes | Apache ECharts 6.1.0 | 183 136 |

Ces mesures portent sur le JavaScript des bibliothèques. Elles excluent la feuille de style de l’application, les adaptations aux données du tapis et le temps de rendu pendant une séance. Les écrans livrés réutilisent DayPicker et les graphiques existants.

**Méthode des menus.** Trois petits points d’entrée de production ont été assemblés avec esbuild et minifiés sur le même poste. React et React DOM étaient externes. Le périmètre comprend déclencheur, panneau, entrées et séparateur, avec les primitives de sélection propres à chaque bibliothèque. Chaque sortie JavaScript a été compressée séparément avec gzip. Ces poids comparent le code à intégrer. La manipulation au clavier et l’intégration dans une feuille ont été testées sur la solution livrée.

**Chargement d’Aujourd’hui.** Sur les builds Vite avant et après, les fichiers JavaScript initiaux comprennent le point d’entrée et ses imports statiques. Compressés individuellement au même niveau gzip, ils passent d’environ **156 ko à 122 ko**, soit **22 % de moins**. Les pages secondaires se chargent à l’ouverture. Une mesure de temps de chargement sur le réseau du téléphone reste à faire.

## Décisions par composant

Les quatre composants ou auxiliaires devenus inutilisés ont été retirés. `WeekBars` et `LiveIcon` n’avaient plus de rendu appelant. `Switch` n’était employé par aucun formulaire. Le minuteur `useNow` ne servait plus à un écran.


### Navigation et socle

| Composant | Observation ou décision |
| --- | --- |
| [`App`](../../frontend/src/main.tsx) | Chargement des écrans secondaires à leur ouverture. La navigation et le Direct sont disponibles dès le premier chargement. |
| [`ScreenBoundary`](../../frontend/src/main.tsx) | Une erreur de rendu ou de chargement laisse la navigation disponible et propose de recharger l’application. |
| [`ProfileLoading`](../../frontend/src/main.tsx) | Le chargement initial annonce le profil en cours de lecture. |
| [`Shell`](../../frontend/src/components/Shell.tsx) | Les onglets et la barre latérale partagent les mêmes destinations. Le Direct conserve sa propre surface. |
| [`Page`](../../frontend/src/components/Shell.tsx) | Le titre du document suit l’écran ouvert. Le grand titre et les actions restent lisibles sur téléphone. |
| [`TabBar`](../../frontend/src/components/Shell.tsx) | Les cinq destinations restent identifiables à 320 px, y compris Aujourd’hui. Conserver les libellés sous les pictogrammes. |
| [`Sidebar`](../../frontend/src/components/Shell.tsx) | Destination active plus visible. Réglages est accessible en bas, à proximité du profil. |
| [`SidebarProfile`](../../frontend/src/components/Shell.tsx) | Le lecteur d’écran annonce le changement de profil et son nom. L’initiale décorative est masquée. |
| [`ProfileButton`](../../frontend/src/components/Shell.tsx) | Sur téléphone, conserver une cible tactile de 44 px autour de l’initiale. |
| [`ProfileSheet`](../../frontend/src/components/Shell.tsx) | Le profil actif et l’accès aux réglages se trouvent dans la même feuille. Elle bénéficie de la gestion native du focus. |
| [`NewProfileSheet`](../../frontend/src/components/Shell.tsx) | Garder une création distincte du simple changement de profil et son erreur à proximité du formulaire. |
| [`ProfilesSync`](../../frontend/src/components/Shell.tsx) | Synchronise le profil sans ajouter de contrôle visible à la navigation. |
| [`SimulationBadge`](../../frontend/src/components/Shell.tsx) | Le mode d’essai est indiqué en texte dans l’en-tête. Le statut reste identifiable sans connaître sa couleur. |
| [`ConnectingHint`](../../frontend/src/components/Shell.tsx) | Conserver le retour de connexion temporisé pour éviter un clignotement au chargement. |
| [`ServerBanner`](../../frontend/src/components/Shell.tsx) | Afficher l’indisponibilité du serveur et laisser les informations de diagnostic accessibles. |
| [`ExecutionProvider`](../../frontend/src/lib/execution.tsx) | Le flux de séance vit au-dessus de la navigation. L’ouverture d’une autre page conserve le suivi. |
| [`Launcher`](../../frontend/src/launcher/Launcher.tsx) | La fenêtre Windows regroupe démarrage, arrêt, mode et accès réseau. Son utilisation a permis de relancer le serveur pendant que le tapis était inactif. |

### Commandes, listes et formulaires

| Composant | Observation ou décision |
| --- | --- |
| [`Button`](../../frontend/src/components/ui.tsx) | Une action a le type bouton par défaut. Les formulaires qui soumettent des données demandent explicitement ce comportement. |
| [`Chip`](../../frontend/src/components/ui.tsx) | Le choix actif expose son état en plus du fond contrasté. La cible convient aux filtres tactiles. |
| [`ChipRow`](../../frontend/src/components/ui.tsx) | Les filtres défilent horizontalement sur téléphone et se répartissent sur plusieurs lignes sur PC. |
| [`Menu`](../../frontend/src/components/Menu.tsx) | Radix gère les flèches, la recherche par initiale, la fermeture et la position. Une option peut ouvrir une feuille et lui transmettre le focus. |
| [`SearchField`](../../frontend/src/components/ui.tsx) | Effacer la recherche restitue immédiatement le curseur au champ. Vérifié avec une recherche sans résultat. |
| [`Disclosure`](../../frontend/src/components/ui.tsx) | Le dépliage garde le contrôle associé au contenu. Conserver cet accès secondaire pour explications et détails. |
| [`Facts`](../../frontend/src/components/ui.tsx) | Les couples libellé/valeur conviennent aux paramètres d’estimation et aux diagnostics. |
| [`StatusLabel`](../../frontend/src/components/ui.tsx) | Un libellé textuel accompagne la couleur d’état. Les états restent compréhensibles en lecture linéaire. |
| [`SectionHeader`](../../frontend/src/components/ui.tsx) | Le titre de niveau deux structure chaque section. Une action éventuelle reste alignée à droite. |
| [`Group`](../../frontend/src/components/ui.tsx) | Les lignes d’un même sujet partagent une surface et un titre. Réutilisé pour chaque mois de bilans. |
| [`Row`](../../frontend/src/components/ui.tsx) | Lien, action et information statique ont chacun leur élément HTML. Le chevron indique une navigation ou une action. |
| [`Tile`](../../frontend/src/components/ui.tsx) | La couleur et le pictogramme distinguent les catégories. Le texte utile reste sur la ligne associée. |
| [`Segmented`](../../frontend/src/components/ui.tsx) | Le bouton radio sélectionné est annoncé. Conserver le clavier pour les vues exclusives de la bibliothèque et des graphiques. |
| [`Avatar`](../../frontend/src/components/ui.tsx) | L’initiale est décorative. Le bouton de profil fournit le nom complet et une cible plus grande que le disque. |
| [`ControlRow`](../../frontend/src/components/ui.tsx) | Aligne le réglage et sa commande. Conserver la possibilité de développer le libellé sur plusieurs lignes. |
| [`Stepper`](../../frontend/src/components/ui.tsx) | La saisie directe complète les boutons plus et moins. Les bornes désactivent la commande correspondante. |
| [`Sheet`](../../frontend/src/components/ui.tsx) | Un dialogue HTML modal gère le focus, Échap et l’arrière-plan inactif. La feuille part du bas sur téléphone et reste centrée sur PC. |
| [`Metric`](../../frontend/src/components/ui.tsx) | Valeur et unité sont distinctes. Les chiffres tabulaires limitent les sauts de largeur. |
| [`StatGrid`](../../frontend/src/components/ui.tsx) | La synthèse compacte conserve deux colonnes lorsque le panneau est étroit. Sur l’accueil la largeur du panneau décide du passage à quatre. |
| [`Glyph`](../../frontend/src/components/ui.tsx) | Le disque commun aligne les icônes de séance, du coach et des états vides. |
| [`Skeleton`](../../frontend/src/components/ui.tsx) | Une seule place réservée pour un élément unique. Le texte de statut reste accessible pendant le chargement. |

### Icônes et graphiques

| Composant | Observation ou décision |
| --- | --- |
| [`Svg`](../../frontend/src/components/Icons.tsx) | Les pictogrammes de navigation partagent un dessin homogène et accompagnent des liens nommés. |
| [`PlanningIcon`](../../frontend/src/components/Icons.tsx) | Le calendrier différencie le planning de l’historique dans les deux navigations. |
| [`TodayIcon`](../../frontend/src/components/Icons.tsx) | L’anneau identifie Aujourd’hui, aussi bien dans la barre latérale que dans les onglets. |
| [`LibraryIcon`](../../frontend/src/components/Icons.tsx) | Le même symbole relie la bibliothèque et son état vide. |
| [`HistoryIcon`](../../frontend/src/components/Icons.tsx) | Les barres reconnaissables en petit identifient les bilans. Le texte « Bilans » reste affiché. |
| [`CoachIcon`](../../frontend/src/components/Icons.tsx) | La bulle se retrouve sur la destination Coach et dans les actions de suivi. |
| [`RunIcon`](../../frontend/src/components/Icons.tsx) | La silhouette marque la prochaine séance et permet de distinguer les formats de course. |
| [`Ring`](../../frontend/src/components/charts.tsx) | Repris pour les objectifs chiffrés complets. Le texte donne valeur et cible. À zéro, le trait de progression disparaît. |
| [`ProgrammeMini`](../../frontend/src/components/charts.tsx) | Le profil compact conserve les durées relatives des blocs. Il s’ajuste désormais à l’espace disponible sur l’accueil étroit. |
| [`ProgrammeChart`](../../frontend/src/components/charts.tsx) | Conserver les deux échelles fixes et la sélection d’un segment par flèches, doigt ou boutons. Les consignes numériques complètent la forme. |
| [`TimeChart`](../../frontend/src/components/charts.tsx) | Le curseur commun relie les mesures et les interruptions. Garder la distinction entre consigne, mesure présente et mesure absente. |

### Aujourd’hui, objectif et séances

| Composant | Observation ou décision |
| --- | --- |
| [`Today`](../../frontend/src/features/Today.tsx) | Séance, démarrage, accès au détail, mesures et profil sont réunis. Sur PC, objectif, planning et dernier bilan utilisent la seconde colonne. |
| [`TodayGoal`](../../frontend/src/features/TodayGoal.tsx) | La création d’un objectif occupe une seule ligne. Un objectif actif donne accès à son repère, aux séances retenues et à la suite. |
| [`PeriodResult`](../../frontend/src/features/TodayGoal.tsx) | L’anneau accompagne une valeur complète. Les résultats partiels, observations qualitatives et unités gardent leur restitution textuelle. |
| [`GoalEditor`](../../frontend/src/features/TrainingGoal.tsx) | Champs d’objectif et listes sont plus lisibles sur téléphone. Les champs passent sur une colonne lorsque les libellés le demandent. |
| [`Library`](../../frontend/src/features/Library.tsx) | La bibliothèque personnelle associe recherche, filtres et compteur. Le bouton de création est nommé sur PC. |
| [`FilterMenu`](../../frontend/src/features/Library.tsx) | L’état choisi reste visible dans la capsule. Le menu indique l’option en cours au clavier et au toucher. |
| [`Discover`](../../frontend/src/features/Discover.tsx) | Conserver les réglages de cible et de difficulté avant les formats. Le menu de difficulté utilise la même interaction que les filtres. |
| [`TargetRows`](../../frontend/src/features/Discover.tsx) | Le réglage de la cible reste disponible dans la feuille d’aperçu avec son unité et ses bornes. |
| [`EffortBreakdown`](../../frontend/src/features/Discover.tsx) | Associe la proportion visuelle d’effort à une légende lisible. La barre seule ne porte pas l’information. |
| [`Method`](../../frontend/src/features/Discover.tsx) | Les explications et leurs sources restent repliées sous l’aperçu pour donner la priorité au contenu de la séance. |
| [`WorkoutCard`](../../frontend/src/components/WorkoutCard.tsx) | Le titre prend le niveau de sa page. Le chevron est réservé aux cartes ouvrant une autre vue. |
| [`WorkoutLabels`](../../frontend/src/components/WorkoutCard.tsx) | Le sous-titre réunit niveau ou plage de vitesse et nombre de segments. Dans le coach, il indique aussi l’objectif de la proposition. |
| [`Workout`](../../frontend/src/features/Workout.tsx) | Les actions de version, modification et duplication restent liées à la séance consultée. Le choix de version utilise le menu accessible. |
| [`WorkoutSummary`](../../frontend/src/components/WorkoutSummary.tsx) | Une même synthèse affiche les prévisions, leur explication et le choix graphique ou segments dans les vues qui l’emploient. |
| [`WeightLink`](../../frontend/src/components/WorkoutSummary.tsx) | Une estimation indisponible faute de poids mène au réglage du profil. |
| [`WorkoutLoading`](../../frontend/src/components/WorkoutSummary.tsx) | Annonce le chargement et réserve la place des cartes attendues. |
| [`WorkoutError`](../../frontend/src/components/WorkoutSummary.tsx) | L’erreur reste lisible et propose une reprise lorsque le composant reçoit une action de réessai. |
| [`WorkoutBlocks`](../../frontend/src/components/WorkoutBlocks.tsx) | Garde la liste textuelle des consignes et les répétitions en complément du graphique. |
| [`StepRow`](../../frontend/src/components/WorkoutBlocks.tsx) | Chaque segment donne son type, sa durée, sa vitesse et sa pente dans une ligne lisible. |
| [`Editor`](../../frontend/src/features/Editor.tsx) | Conserve les entrées création, modification, import et proposition, avec les états de chargement associés. |
| [`EditorForm`](../../frontend/src/features/Editor.tsx) | Vingt blocs se parcourent en liste. Chaque résumé expose ses consignes. Un bloc erroné reste signalé une fois replié. |
| [`NumberField`](../../frontend/src/features/Editor.tsx) | La saisie numérique et les petits ajustements restent accessibles dans le bloc ouvert, avec une erreur près du champ. |
| [`MenuRow`](../../frontend/src/features/Editor.tsx) | Objectif, niveau et type de bloc emploient le même menu. Sa liste reste disponible à proximité des bords de fenêtre. |
| [`StepFields`](../../frontend/src/features/Editor.tsx) | Les trois consignes restent groupées avec le type de bloc. L’aperçu se recalcule à partir des entrées. |

### Planning

| Composant | Observation ou décision |
| --- | --- |
| [`Planning`](../../frontend/src/features/Planning.tsx) | Le passage Semaine/Mois conserve la date sélectionnée. L’historique du jour demeure accessible dans les deux vues. |
| [`WeekPlanning`](../../frontend/src/features/Planning.tsx) | Sur PC, la semaine vide utilise sa largeur pour rapprocher calendrier et préparation. La semaine renseignée conserve son organisation. |
| [`Phases`](../../frontend/src/features/Planning.tsx) | Les étapes datées du programme restent consultables à côté de la préparation hebdomadaire. |
| [`SetupSheet`](../../frontend/src/features/Planning.tsx) | Disponibilités, durée et lieu précèdent la demande au coach. La commande de préparation reste visible dans la feuille. |
| [`ReviewSheet`](../../frontend/src/features/Planning.tsx) | Dates et séances peuvent être relues avant confirmation. La confirmation reste distincte de l’ouverture de la proposition. |
| [`OutdoorSheet`](../../frontend/src/features/Planning.tsx) | Saisie de la durée réalisée, de la distance et du ressenti au sein de la sortie prévue. |
| [`SessionRow`](../../frontend/src/features/Planning.tsx) | Une séance planifiée regroupe son statut, son objectif et les actions adaptées à ce statut. |
| [`HistoryRow`](../../frontend/src/features/Planning.tsx) | Le bilan historique s’ouvre depuis sa date sans exiger une séance planifiée correspondante. |
| [`PlanningStatus`](../../frontend/src/features/PlanningCalendar.tsx) | Préserver le symbole et le libellé de statut afin de ne pas dépendre de la couleur du calendrier. |
| [`StatusMark`](../../frontend/src/features/PlanningCalendar.tsx) | Les petits repères ajoutent la forme au code couleur dans les cellules de date. |
| [`CalendarMarks`](../../frontend/src/features/PlanningCalendar.tsx) | Une journée chargée distingue l’entrée principale des séances supplémentaires. |
| [`ActivityMeta`](../../frontend/src/features/PlanningCalendar.tsx) | La durée et le statut accompagnent les liens de bilans d’une journée. |
| [`VenueIcon`](../../frontend/src/features/PlanningCalendar.tsx) | Tapis et extérieur conservent leurs pictogrammes distincts à côté du libellé de lieu. |
| [`PlanningViews`](../../frontend/src/features/PlanningCalendar.tsx) | Les deux destinations restent accessibles au clavier, avec une vue sélectionnée identifiable. |
| [`PlanningPeriod`](../../frontend/src/features/PlanningCalendar.tsx) | Période précédente, suivante et retour à aujourd’hui restent groupés autour du libellé de période. |
| [`WeekDays`](../../frontend/src/features/PlanningCalendar.tsx) | Le nom du bouton reprend le jour et le numéro visibles. Sa description fournit la date complète et les séances. Les flèches déplacent la sélection. |
| [`MonthPlanning`](../../frontend/src/features/PlanningMonth.tsx) | Conserver DayPicker et l’ouverture du détail sous la grille sur téléphone ou à côté sur PC. |
| [`MonthButton`](../../frontend/src/features/PlanningMonth.tsx) | La personnalisation du contenu conserve le bouton du calendrier, son focus et ses flèches de navigation. |
| [`MonthDay`](../../frontend/src/features/PlanningMonth.tsx) | Les bilans partageant une date conservent des liens distincts. Vérifié avec deux enregistrements à quelques minutes d’intervalle. |

### Bilans et course

| Composant | Observation ou décision |
| --- | --- |
| [`Reports`](../../frontend/src/features/Reports.tsx) | L’historique a un titre identifiable et des sections mensuelles. Le dernier bilan utilise la même ligne avec sa date complète. |
| [`RecordingRows`](../../frontend/src/features/Reports.tsx) | Regroupe les pages de résultats par mois. La lecture écarte les réponses devenues obsolètes et propose de réessayer après une coupure. |
| [`RecordingRow`](../../frontend/src/features/Reports.tsx) | Le titre utilise toute la largeur utile. L’heure distingue les doublons apparents. Durée, statut et ressenti passent sur une ligne séparée. |
| [`Report`](../../frontend/src/features/Report.tsx) | Le ressenti et la suite du programme passent avant les réglages de transfert vers le téléphone. |
| [`Feeling`](../../frontend/src/features/Report.tsx) | Le ressenti reste facultatif et fournit sa propre confirmation ou erreur d’enregistrement. |
| [`Curves`](../../frontend/src/features/Report.tsx) | Les courbes du bilan conservent une légende, les unités et la sélection temporelle. |
| [`Blocks`](../../frontend/src/features/Report.tsx) | L’analyse par bloc garde les écarts entre séance prévue et séance enregistrée consultables. |
| [`Details`](../../frontend/src/features/Report.tsx) | Les événements techniques se déplient à la demande et les longues listes sont paginées. |
| [`CourseTest`](../../frontend/src/features/CourseTest.tsx) | L’accès depuis Aujourd’hui ouvre un Direct isolé. Le résultat de cet essai a été vérifié en simulation. |
| [`Direct`](../../frontend/src/features/Direct.tsx) | Le mode course possède son titre de page. Les commandes et mesures restent lisibles en portrait et en paysage. |
| [`StartButton`](../../frontend/src/features/Direct.tsx) | Le verbe « Commencer » ouvre la préparation de la séance retenue. |
| [`Confirmations`](../../frontend/src/features/Direct.tsx) | Les confirmations de clé et de bande libre restent distinctes dans la préparation du départ ou de la reprise. |
| [`ExecutionSheets`](../../frontend/src/features/Direct.tsx) | La préparation et les confirmations utilisent le dialogue modal commun. Le parcours de course a été contrôlé en simulation. |
| [`ReturnToPreparation`](../../frontend/src/features/Direct.tsx) | L’utilisateur peut retrouver la préparation qu’il a quittée grâce au nom de la séance. |
| [`Activity`](../../frontend/src/features/Direct.tsx) | La capsule donne accès au Direct pendant une séance. Son état dépend du flux reçu. |
| [`LiveCurves`](../../frontend/src/features/Direct.tsx) | L’historique de la séance en cours conserve courbes et repères temporels dans un panneau secondaire. |
| [`Progress`](../../frontend/src/features/Direct.tsx) | La progression du programme complète les mesures numériques et s’appuie sur la durée active. |
| [`LiveAdjustments`](../../frontend/src/features/Direct.tsx) | Les ajustements restent dans un panneau propre avec les consignes et les limites disponibles. |
| [`PageSteps`](../../frontend/src/features/Direct.tsx) | Les contrôles de passage entre vues ont une désignation et une sélection courante. |
| [`WorkoutProgram`](../../frontend/src/features/Direct.tsx) | Le panneau Blocs garde les consignes accessibles sans quitter la séance en cours. |
| [`DeviceDetails`](../../frontend/src/features/Direct.tsx) | Le panneau Tapis met les informations techniques derrière une action explicite. |
| [`CourseReadout`](../../frontend/src/features/CourseView.tsx) | Le bloc courant, son avancement et les mesures principales restent groupés pendant la course. |
| [`BlockReadings`](../../frontend/src/features/CourseView.tsx) | Le couple allure et temps restant garde de grands chiffres et des unités distinctes. |
| [`CourseChart`](../../frontend/src/features/CourseView.tsx) | La vue Graphique conserve son profil vitesse/pente et ses repères dans les deux orientations. |
| [`CourseData`](../../frontend/src/features/CourseView.tsx) | La vue Données offre une lecture chiffrée quand le graphique est moins commode pendant l’effort. |
| [`NextBlock`](../../frontend/src/features/CourseView.tsx) | L’aperçu du bloc suivant aide à anticiper le changement de consigne. |

### Coach, réglages et échanges

| Composant | Observation ou décision |
| --- | --- |
| [`Coach`](../../frontend/src/features/Coach.tsx) | Conversation plus lisible et mouvement de défilement adapté à la préférence système. Les propositions restent directement accessibles. |
| [`UserMessage`](../../frontend/src/features/Coach.tsx) | Un message long se replie en conservant une commande explicite pour lire le texte complet. |
| [`IconButton`](../../frontend/src/features/Coach.tsx) | Les actions compactes du coach portent leur nom accessible en plus du pictogramme. |
| [`CoachQuestions`](../../frontend/src/components/CoachQuestions.tsx) | Les choix du coach autorisent une réponse libre. Garder le texte des réponses visible dans la conversation. |
| [`CoachMemory`](../../frontend/src/features/CoachMemory.tsx) | La mémoire du profil se consulte dans une feuille. Vérification de l’ouverture depuis le coach. |
| [`WorkoutProposalCard`](../../frontend/src/components/WorkoutProposal.tsx) | Une proposition a une seule commande de détail. Son badge d’ajustement a été éclairci pour rendre le petit texte lisible. |
| [`WorkoutDifferences`](../../frontend/src/components/WorkoutProposal.tsx) | Chaque comparaison relie correctement le nom de la mesure et ses valeurs. Les différences détaillées par segment restent repliables. |
| [`Settings`](../../frontend/src/features/Settings.tsx) | Réglages accessible directement depuis la barre PC. Les réglages du profil et de l’application gardent leurs propres rubriques. |
| [`WeightInput`](../../frontend/src/features/Settings.tsx) | Conserver une valeur effaçable, l’unité et un retour d’enregistrement pour les estimations de calories. |
| [`NameInput`](../../frontend/src/features/Settings.tsx) | La modification du nom présente sa validation et un retour en cas d’erreur. |
| [`DeleteProfile`](../../frontend/src/features/Settings.tsx) | La suppression reste une commande distincte avec confirmation. Revue du code, sans suppression de profil. |
| [`ProfileSettings`](../../frontend/src/features/Settings.tsx) | Les préférences du profil sont regroupées et le changement de profil reste accessible. |
| [`ApplicationSettings`](../../frontend/src/features/Settings.tsx) | Les informations de serveur et les adresses du téléphone restent sélectionnables dans une rubrique technique. |
| [`ChatGPTSettings`](../../frontend/src/features/ChatGPTSettings.tsx) | La connexion au coach reste distincte des réglages personnels avec un retour sur son état. |
| [`TreadmillSettings`](../../frontend/src/features/TreadmillSettings.tsx) | La feuille RUN500 regroupe l’état de connexion et les diagnostics. Ouverture contrôlée sur PC. |
| [`PhoneHealth`](../../frontend/src/features/PhoneHealth.tsx) | Le bouton secondaire sur PC précise « Configurer mon téléphone ». Le bilan et la suite du programme gardent la priorité. |
| [`AppleSetup`](../../frontend/src/features/PhoneHealth.tsx) | Les étapes de configuration Apple restent dans la section du téléphone concerné. |
| [`ShortcutSetup`](../../frontend/src/features/AppleHealthExport.tsx) | Les instructions de configuration du raccourci restent accessibles depuis le transfert Apple. |
| [`AppleHealthExport`](../../frontend/src/features/AppleHealthExport.tsx) | Les prérequis et le retour de transfert restent propres au parcours Apple. |
| [`FitnessSyncerExport`](../../frontend/src/features/FitnessSyncerExport.tsx) | Garder les réglages et les erreurs de l’export dans sa section dédiée. |
| [`FouleeImport`](../../frontend/src/features/FouleeImport.tsx) | Une commande du menu ouvre la feuille d’import. Échap rend le focus au bouton de création. Aucun fichier personnel importé. |
| [`FouleeTransfer`](../../frontend/src/features/FouleeImport.tsx) | La réception d’une séance conserve ses validations du profil et des vitesses avant édition. |

### Autres surfaces

| Surface | Examen |
| --- | --- |
| Compagnon Santé Android | Lecture des dialogues natifs d’association, de confirmation et de dissociation dans [SaveWorkout.java](../../android/src/fr/fitnessapp/sante/SaveWorkout.java). Le transfert vers Santé Connect demande une vérification sur téléphone. |
| Diagnostic Bluetooth | Le [POC de diagnostic](../../poc/static/index.html) reste séparé de l’application sportive. Sa découverte, ses mesures et ses commandes relèvent de la réception matérielle. |
