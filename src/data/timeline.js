// Chronologie 2006 → 2046 de chaque salle.
// Passé et présent (jusqu'en 2026) : faits réels et vérifiables, avec les personnes qui y ont contribué.
// Futur (après 2026) : scénario imaginé pour le musée ; ces personnages sont fictifs (fiction: true)
// et l'interface l'indique toujours.

export const Y0 = 2006
export const Y1 = 2046
export const PRESENT = 2026

/** Passé jusqu'en 2018, présent de 2019 à 2026, futur ensuite. */
export const eraOf = (year) => (year <= 2018 ? 'past' : year <= PRESENT ? 'present' : 'future')
export const ERA_LABEL = { past: 'Passé', present: 'Présent', future: 'Futur imaginé' }

const real = (n, r) => ({ n, r })
const fiction = (n, r) => ({ n, r, fiction: true })

export const TIMELINE = {
  ecole: [
    { y: 2006, t: 'Des cours en vidéo pour tous', p: real('Sal Khan', 'Fondateur de la Khan Academy'), d: "Sal Khan publie sur YouTube ses premiers tutoriels de maths, d'abord pour sa cousine. Ils donneront naissance à la Khan Academy." },
    { y: 2012, t: 'Les grandes universités, en accès libre', p: real('Daphne Koller et Andrew Ng', 'Cofondateurs de Coursera'), d: "Deux professeurs de Stanford ouvrent des cours universitaires en ligne au monde entier, sur Coursera." },
    { y: 2020, t: "L'école à la maison", d: "En avril 2020, environ 1,6 milliard d'élèves ne peuvent plus aller à l'école : l'enseignement à distance se généralise en quelques semaines." },
    { y: 2023, t: 'Un tuteur qui ne donne pas les réponses', p: real('Sal Khan', 'Khan Academy'), d: "Khanmigo, tuteur conversationnel, guide l'élève par des questions plutôt que de lui souffler la solution." },
    { y: 2028, t: "L'École Sans Murs ouvre", p: fiction('Inès Moreau', 'Pédagogue et ingénieure'), d: "Chaque enfant dispose d'un tuteur patient qui s'adapte à son rythme, et apprend au contact de ses voisins." },
    { y: 2038, t: 'Une bibliothèque vivante par village', p: fiction('Kofi Mensah', 'Bibliothécaire de Tamale'), d: "Les villages isolés reçoivent une bibliothèque vivante : savoirs locaux et mondiaux dialoguent dans toutes les langues." },
  ],
  ocean: [
    { y: 2009, t: "Des « points d'espoir » pour l'océan", p: real('Sylvia Earle', 'Océanographe'), d: "Lauréate du TED Prize, elle lance Mission Blue : un réseau de zones marines exceptionnelles à protéger." },
    { y: 2013, t: 'Retirer le plastique des mers', p: real('Boyan Slat', 'Fondateur de The Ocean Cleanup'), d: "Très jeune, il fonde The Ocean Cleanup pour concevoir des systèmes qui collectent les déchets plastiques des océans et des fleuves." },
    { y: 2016, t: 'Le corail blanchit', d: "La Grande Barrière de corail subit un blanchissement massif, le plus sévère connu à l'époque : l'alerte est mondiale." },
    { y: 2022, t: '30 % protégé d’ici 2030', d: "À Montréal, les États s'engagent à protéger 30 % des terres et des mers d'ici 2030." },
    { y: 2031, t: 'Les récifs biofabriqués', p: fiction('Maëlys Kerjean', 'Biologiste marine'), d: "Pêcheurs, biologistes et imprimantes 3D plantent des récifs de corail qui absorbent le carbone et ramènent la vie." },
    { y: 2040, t: "L'océan chante de nouveau", p: fiction('Ayo Tanaka', 'Capitaine de pêche reconvertie'), d: "Les baleines reviennent dans des mers que l'on croyait perdues ; les hydrophones captent leurs chants." },
  ],
  soleil: [
    { y: 2006, t: 'ITER : sept partenaires, un soleil', d: "À Paris, l'Union européenne, la Chine, l'Inde, le Japon, la Corée, la Russie et les États-Unis signent l'accord pour construire ITER, réacteur de fusion international à Cadarache." },
    { y: 2016, t: 'Le stellarator Wendelstein 7-X', d: "En Allemagne, le stellarator produit son premier plasma d'hydrogène : une autre voie, aux aimants torsadés, vers la fusion." },
    { y: 2021, t: 'Un aimant de 20 teslas', p: real('Bob Mumgaard', 'PDG de Commonwealth Fusion Systems'), d: "Avec le MIT, sa société teste un aimant supraconducteur de 20 teslas, clé de réacteurs bien plus compacts." },
    { y: 2022, t: "L'allumage de la fusion", p: real('Annie Kritcher', 'Physicienne, Lawrence Livermore'), d: "Au National Ignition Facility, une expérience libère pour la première fois plus d'énergie de fusion que les lasers n'en ont apporté à la cible." },
    { y: 2034, t: 'Un réacteur de la taille d’un piano', p: fiction('Hana Sørensen', 'Ingénieure en fusion compacte'), d: "Un réacteur domestique alimente tout un quartier : l'énergie propre devient un bien commun." },
    { y: 2041, t: 'Chaque village a son soleil', p: fiction('Rafael Duarte', 'Électricien-formateur'), d: "Des mini-réacteurs partagés remplacent les groupes électrogènes dans les villages isolés." },
  ],
  ciel: [
    { y: 2006, t: 'Le plan secret de Tesla', p: real('Elon Musk', 'Cofondateur de Tesla'), d: "Tesla publie son « plan secret » : commencer par un roadster électrique, puis viser des modèles accessibles." },
    { y: 2015, t: 'Un train à 603 km/h', d: "Le train à sustentation magnétique de JR Central bat le record de vitesse ferroviaire, à 603 km/h." },
    { y: 2016, t: 'Le tour du monde au soleil', p: real('Bertrand Piccard et André Borschberg', 'Pilotes de Solar Impulse'), d: "Solar Impulse 2 achève un tour du monde sans une goutte de carburant." },
    { y: 2020, t: 'Premier avion électrique certifié', d: "Le Pipistrel Velis Electro reçoit de l'agence européenne EASA le premier certificat de type pour un avion électrique." },
    { y: 2036, t: 'Un continent en une matinée', p: fiction('Noor Haddad', 'Cheffe de ligne grande vitesse'), d: "Les trains à sustentation traversent le continent sans bruit ni fumée, et desservent les campagnes." },
    { y: 2044, t: 'Le ciel redevient silencieux', p: fiction('Tiago Ferreira', 'Pilote de cargo électrique'), d: "Les petits appareils électriques relient les îles et les montagnes ; le ciel a retrouvé ses oiseaux." },
  ],
  langues: [
    { y: 2006, t: 'Traduire par les statistiques', d: "Google Translate ouvre au public : la traduction automatique apprend des textes déjà traduits." },
    { y: 2007, t: 'Documenter les langues menacées', p: real('K. David Harrison', 'Linguiste, Living Tongues Institute'), d: "Avec National Geographic, il lance « Enduring Voices » pour enregistrer des langues sur le point de disparaître." },
    { y: 2017, t: 'Une voix collective et libre', d: "Mozilla lance Common Voice, un corpus de voix ouvert nourri par des volontaires dans de nombreuses langues." },
    { y: 2022, t: 'Deux cents langues, un modèle', d: "Le projet « No Language Left Behind » de Meta publie un modèle capable de traduire 200 langues, dont des langues peu dotées." },
    { y: 2037, t: 'Les langues retrouvées', p: fiction('Amaru Quispe', 'Linguiste et locuteur de quechua'), d: "Une IA frugale et ouverte transmet les langues rares aux enfants : trois mille langues menacées retrouvent des locuteurs." },
    { y: 2045, t: 'Le traducteur ouvert', p: fiction('Lucía Ferrer', "Ingénieure d'IA éthique"), d: "Chacun parle dans sa langue et est compris de tous, sans que les langues dominantes écrasent les autres." },
  ],
  medecine: [
    { y: 2006, t: 'Reprogrammer une cellule adulte', p: real('Shinya Yamanaka', 'Prix Nobel de médecine 2012'), d: "Il obtient les premières cellules souches pluripotentes induites : une cellule adulte peut redevenir embryonnaire." },
    { y: 2012, t: 'Les ciseaux génétiques', p: real('Jennifer Doudna et Emmanuelle Charpentier', 'Prix Nobel de chimie 2020'), d: "Elles montrent que CRISPR-Cas9 peut couper l'ADN à l'endroit voulu : la correction du génome devient possible." },
    { y: 2020, t: "Le vaccin à ARN messager", p: real('Katalin Karikó et Drew Weissman', 'Prix Nobel de médecine 2023'), d: "Leurs travaux sur l'ARN messager rendent possibles les vaccins contre la Covid-19, autorisés dès la fin 2020." },
    { y: 2021, t: 'Le repliement des protéines résolu', p: real('Demis Hassabis et John Jumper', 'Prix Nobel de chimie 2024'), d: "AlphaFold prédit la forme de protéines avec une précision inédite et rend sa base de données accessible à tous." },
    { y: 2039, t: 'Les diagnostics tombent dans le domaine commun', p: fiction('Aïcha Benali', "Infirmière de village"), d: "Une infirmière dispose des mêmes outils qu'un grand hôpital ; les épidémies se règlent à l'échelle du monde." },
    { y: 2044, t: 'Des thérapies génétiques pour tous', p: fiction('Dr Samuel Adeyemi', 'Généticien'), d: "Les traitements nés dans un laboratoire sont produits localement, sans brevet bloquant les malades." },
  ],
  foret: [
    { y: 2006, t: 'Le mur végétal du quai Branly', p: real('Patrick Blanc', 'Botaniste'), d: "Le botaniste couvre de plantes une façade du musée du quai Branly à Paris : le jardin vertical entre dans la ville." },
    { y: 2014, t: 'Deux tours couvertes de forêt', p: real('Stefano Boeri', 'Architecte'), d: "À Milan, le Bosco Verticale porte plus de neuf cents arbres sur deux tours d'habitation." },
    { y: 2019, t: 'Singapour : 30 en 30', d: "Singapour fixe l'objectif de produire 30 % de ses besoins alimentaires sur place d'ici 2030, notamment en agriculture urbaine." },
    { y: 2021, t: 'Des forêts de poche', p: real('Akira Miyawaki', 'Écologue, disparu en 2021'), d: "Sa méthode de mini-forêts denses d'espèces locales inspire des centaines de plantations urbaines dans le monde." },
    { y: 2040, t: 'La Forêt Verticale', p: fiction('Camille Roy', 'Paysagiste'), d: "Les tours se couvrent de forêts qui filtrent l'air, rafraîchissent les rues et nourrissent les habitants." },
    { y: 2046, t: 'Chaque façade est un jardin', p: fiction('Tomás Vidal', 'Jardinier de quartier'), d: "Les façades sont cultivées par ceux qui y vivent : la ville produit une part de son alimentation." },
  ],
  mains: [
    { y: 2006, t: 'Une cheville bionique', p: real('Hugh Herr', 'Directeur du groupe de biomécatronique du MIT'), d: "Lui-même amputé, il cofonde iWalk, qui concevra une cheville motorisée restituant une marche naturelle." },
    { y: 2009, t: "Un écran tactile qui parle", d: "VoiceOver arrive sur l'iPhone 3GS : un écran tactile devient utilisable par les personnes aveugles." },
    { y: 2018, t: 'Une manette pour tous', d: "Microsoft lance la manette adaptative Xbox, conçue avec des joueurs en situation de handicap." },
    { y: 2023, t: 'Retrouver la parole par la pensée', p: real('Edward Chang', 'Neurochirurgien, UCSF'), d: "Une neuroprothèse traduit l'activité cérébrale d'une femme paralysée en parole et en expressions faciales sur un avatar." },
    { y: 2038, t: 'Des villes pensées pour chacun', p: fiction('Marco Bellini', 'Urbaniste du design universel'), d: "Ce qui était conçu pour quelques-uns se révèle bénéfique à tous : rues, écrans et services s'adaptent à chaque personne." },
    { y: 2043, t: 'Les Mains Ouvertes', p: fiction('Léa N’Diaye', 'Ingénieure en prothèses sensibles'), d: "Des prothèses sensibles restituent le toucher ; le numérique devient enfin inclusif." },
  ],
  etoiles: [
    { y: 2008, t: 'Une fusée privée atteint l’orbite', p: real('Elon Musk', 'Fondateur de SpaceX'), d: "Le Falcon 1 de SpaceX devient le premier lanceur privé à carburant liquide à atteindre l'orbite terrestre." },
    { y: 2015, t: 'Pluton, enfin de près', d: "La sonde New Horizons survole Pluton et révèle un monde de glaces et de montagnes." },
    { y: 2019, t: "La première image d'un trou noir", p: real('Katie Bouman', 'Informaticienne, Event Horizon Telescope'), d: "Un réseau de radiotélescopes répartis sur la planète dévoile l'ombre du trou noir de la galaxie M87." },
    { y: 2022, t: 'Webb ouvre les yeux', d: "Les premières images du télescope spatial James Webb, fruit de la NASA, de l'ESA et de l'agence canadienne, montrent l'Univers lointain." },
    { y: 2035, t: 'Une station pour toutes les nations', p: fiction('Idris Mbeki', 'Commandant de la station commune'), d: "Une station spatiale commune veille sur la Terre, équipée par des agences du monde entier." },
    { y: 2044, t: 'Quarante pays, un télescope', p: fiction('Ilyana Petrova', 'Astrophysicienne'), d: "Un télescope bâti par quarante pays photographie des mondes lointains : regarder le ciel ensemble apprend à se regarder en face." },
  ],
  aube: [
    { y: 2006, t: 'La banque des pauvres', p: real('Muhammad Yunus', 'Prix Nobel de la paix 2006'), d: "Il reçoit le prix Nobel de la paix avec la Grameen Bank pour le microcrédit, qui permet aux plus modestes d'entreprendre." },
    { y: 2014, t: 'Le plus jeune prix Nobel', p: real('Malala Yousafzai', 'Prix Nobel de la paix 2014'), d: "À dix-sept ans, elle reçoit le prix Nobel de la paix pour son combat en faveur de l'éducation des filles." },
    { y: 2015, t: 'Dix-sept objectifs pour 2030', d: "Les États adoptent l'Agenda 2030 et ses objectifs de développement durable, puis l'Accord de Paris sur le climat." },
    { y: 2020, t: 'Partager les vaccins', d: "Le dispositif COVAX est lancé pour répartir plus équitablement l'accès aux vaccins entre les pays." },
    { y: 2036, t: 'Les assemblées citoyennes mondiales', p: fiction('Naïma Rahal', 'Médiatrice'), d: "Des assemblées tirées au sort, connectées dans toutes les langues, proposent des décisions que les États s'engagent à examiner." },
    { y: 2046, t: "La Rotonde de l'Aube", p: fiction('Jun Park', 'Archiviste du musée'), d: "Vingt ans après, malgré les crises, l'Humanité a appris à décider ensemble. L'avenir se construit, une nuit après l'autre." },
  ],
}

export const eventsOf = (roomId) => TIMELINE[roomId] ?? []

export const initials = (name) =>
  name
    .split(/\s+et\s+|\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
