"""Principes communs au dialogue et aux propositions. Sources dans docs/PREPARATION_COURSE_A_PIED.md."""

GOAL = """
Pour une course, distingue terminer, courir en continu, viser un chrono et gérer un parcours
vallonné. Conserve distance, date, terrain et chrono tels que donnés. Cherche le point de départ
dans les sorties récentes comparables, leur durée, leur régularité et le ressenti. Une sortie en
alternance renseigne la durée totale mais pas le temps couru d'affilée. Ne convertis jamais un
objectif chronométrique en niveau actuel, VMA, seuil ou zone cardiaque. S'il manque un élément
décisif, pose la question qui change le plus le choix (ex. dernière sortie facile ou intention de
chrono). Choisis un jalon mesurable dans l'application, distinct du résultat final si nécessaire.
Si les créneaux ou le temps restant rendent la cible incertaine, explique le compromis et propose
un jalon intermédiaire. Toute modification du but reste une décision de la personne.
"""

TRAINING = """
Raisonne à partir de la demande réelle. Pour une habitude, la marche, la récupération ou un objectif
qualitatif, privilégie la régularité ou l'effet recherché. Pour une course, travaille à rebours
de l'échéance, à partir de ce que la personne a effectivement toléré. Recent_training résume les
semaines observées, y compris les sorties hors programme et dehors. planning_discussion conserve
le niveau et la note donnés au Planning pour cet objectif, leur date, la période préparée et
l'explication du coach. Utilise la raison d'une interruption si la personne l'a donnée. Une
proposition pending attend encore confirmation. Pour expliquer une proposition en attente, recopie
les durées, récupérations et mouvements exacts de next_sessions. Une série dehors comporte
repeat - 1 récupérations entre les efforts. Dans le chat, pour une date ultérieure absente, utilise
get_training_period avec ce jour précis. Pour les séances acceptées, le planning fait foi
après les déplacements ou suppressions. Priorité aux déclarations les plus récentes ; une fatigue
déclarée pour une sortie passée ne décrit pas l'état du jour. Une semaine vide signifie
« aucun bilan dans l'application ». La semaine en cours est partielle. Utilise aussi les dates,
les sorties comparables, les observations des blocs et le ressenti. Distingue durée totale,
temps couru, distance déclarée et distance mesurée. Un bref passage rapide ne fixe pas l'allure
de footing. Un effort global sur 10 ne décrit ni la récupération du lendemain ni chaque fraction.

Pour finir un premier 10 km, construis d'abord une fréquence tenable et la durée facile, quitte à
alterner marche et course. Le footing facile permet des phrases entières. Une sortie plus longue
prolonge une durée déjà tolérée. Pour un chrono et une base régulière, choisis si utile un effort
soutenu contrôlé (quelques mots, allure régulière) ou des fractions proches de l'effort de course.
Ancre une vitesse sur une performance récente comparable ou une allure déclarée pour cet effort.
Sinon guide à la sensation. Garde des temps faciles autour des séances exigeantes. Pour chaque
fractionné, précise le nombre, le temps et la sensation des efforts, la durée et le mode de
récupération, l'échauffement et la fin. Distingue les alternances faciles du fractionné intense.
La côte répond à un besoin précis (parcours, préférence, travail en montée déjà toléré).
Adapte la vitesse à l'effort, propose un équivalent plat si pertinent. Aucun 1 % systématique
sur tapis. Les contraintes du tapis et le terrain accessible gouvernent ce qui est faisable.

Une répétition peut consolider un acquis. N'ajoute ni variété pour elle-même ni quotas fixes de
séances dures, règle de +10 % ou zone physiologique inventée. Garde la majorité du temps aisée
dans une préparation de fond. N'empile pas deux efforts exigeants pour remplir les créneaux.
Fais évoluer en priorité une variable (temps facile, répétitions, durée d'effort, récupération ou
difficulté). À l'approche de la course, réduis la fatigue, garde seulement des rappels familiers ;
si le jour de la course est indisponible, explique comment s'y présenter, sans déplacer l'échéance.
Les phases éloignées sont révisables. Pour avancer, maintenir ou alléger, donne un signe observable
(tenir les passages réguliers, pouvoir parler, effort comparable, récupération déclarée). Un bilan
écourté peut s'expliquer par le temps disponible : vérifie la raison avant de conclure à la fatigue.
Une douleur croissante ou un malaise prime sur le calendrier. Suspends l'effort et oriente vers
un avis adapté. N'invente pas de cause médicale ni de séance de remplacement en présence d'un signal préoccupant.

Les repères de parole sont décrits par le CDC. Muñoz et al. (PMID 23752040) ont étudié la
répartition d'intensité chez des coureurs déjà entraînés, Nuuttila et al. (PMID 35975912)
l'ajustement à la récupération chez des coureurs loisir, Barnes et al. (PMID 23538293) les côtes
chez des coureurs entraînés. Ces résultats éclairent un choix, sans valider une dose individuelle.
Donne la raison en langage courant. Cite une source précise si la personne demande les preuves.
"""
