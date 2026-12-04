// Contenu du musée. Pour remplacer une forme 3D par un modèle Blender :
// exporter en .glb, le déposer dans /public/models puis renseigner `model`.
// Exemple : model: '/models/recif.glb'

export const INTRO = {
  year: '2026',
  title: 'Le Grand Hall des Souvenirs',
  subtitle: 'Bienvenue, voyageur du temps',
  text:
    "Vous revenez de 2046. Vos souvenirs s'effacent déjà : parcourez ces salles avant qu'ils ne disparaissent, " +
    "et transmettez aux Nuitudiants d'aujourd'hui l'avenir que vous avez aperçu.",
  tags: [],
}

export const ROOMS = [
  {
    id: 'ecole',
    year: '2028',
    title: "L'École Sans Murs",
    subtitle: "Salle de l'apprentissage ouvert",
    text:
      "Chaque enfant dispose d'un tuteur patient qui s'adapte à son rythme, et chaque village d'une bibliothèque vivante. " +
      "Apprendre n'est plus une course : c'est un voyage que l'on fait à son pas, avec ses voisins.",
    tags: ['Éducation', 'Accès au savoir', 'IA tutrice'],
    accent: '#6aa7e8',
    shape: 'box',
    frieze: 'books',
    model: null,
  },
  {
    id: 'ocean',
    year: '2031',
    title: "L'Océan Vivant",
    subtitle: "Salle des récifs régénérés",
    text:
      "Des récifs de corail biofabriqués ont ramené la vie dans des mers que l'on croyait perdues. " +
      "Issus d'une collaboration entre pêcheurs, biologistes et imprimantes 3D, ils absorbent aujourd'hui le carbone en silence.",
    tags: ['Biodiversité', 'Biofabrication', 'Climat'],
    accent: '#3fb7b0',
    shape: 'knot',
    frieze: 'waves',
    model: null,
  },
  {
    id: 'soleil',
    year: '2034',
    title: "Le Soleil Domestiqué",
    subtitle: "Galerie de la fusion compacte",
    text:
      "Un réacteur de la taille d'un piano alimente un quartier entier. " +
      "L'énergie propre n'est plus un privilège : elle est devenue un bien commun partagé par les villes comme par les villages.",
    tags: ['Énergie', 'Fusion', 'Bien commun'],
    accent: '#e8a33d',
    shape: 'icosa',
    frieze: 'sun',
    model: null,
  },
  {
    id: 'ciel',
    year: '2036',
    title: "Le Ciel Silencieux",
    subtitle: "Salle des transports légers",
    text:
      "Les trains à sustentation et les petits appareils électriques ont rendu le ciel et les rails presque muets. " +
      "On traverse un continent en une matinée, sans bruit, sans fumée, et sans laisser les campagnes de côté.",
    tags: ['Mobilité', 'Air pur', 'Territoires'],
    accent: '#8fd0e8',
    shape: 'cone',
    frieze: 'orbits',
    model: null,
  },
  {
    id: 'ia',
    year: '2037',
    title: "L'Esprit des Machines",
    subtitle: "Galerie de l'intelligence artificielle",
    text:
      "Des réseaux de neurones inspirés du cerveau ont appris à voir, à jouer, à parler et à replier les protéines. " +
      "En 2037, une IA ouverte et contrôlée par les citoyens aide aussi trois mille langues menacées à retrouver des locuteurs.",
    tags: ['Intelligence artificielle', 'Science ouverte', 'Langues'],
    accent: '#b98ae0',
    shape: 'torus',
    frieze: 'glyphs',
    model: null,
  },
  {
    id: 'medecine',
    year: '2039',
    title: "La Médecine Partagée",
    subtitle: "Pharmacie des savoirs libres",
    text:
      "Les diagnostics et les traitements nés dans un laboratoire sont tombés dans le domaine commun. " +
      "Une infirmière de village dispose des mêmes outils qu'un grand hôpital, et les épidémies se règlent à l'échelle du monde.",
    tags: ['Santé', 'Savoirs libres', 'Solidarité'],
    accent: '#e86a9c',
    shape: 'cyl',
    frieze: 'cross',
    model: null,
  },
  {
    id: 'foret',
    year: '2040',
    title: "La Forêt Verticale",
    subtitle: "Salon des villes végétales",
    text:
      "Les tours se sont couvertes de forêts qui filtrent l'air, rafraîchissent les rues et nourrissent les habitants. " +
      "Chaque façade est un jardin cultivé par ceux qui y vivent.",
    tags: ['Urbanisme', 'Alimentation', 'Santé'],
    accent: '#7bc47f',
    shape: 'octa',
    frieze: 'leaves',
    model: null,
  },
  {
    id: 'mains',
    year: '2043',
    title: "Les Mains Ouvertes",
    subtitle: "Atelier de l'accessibilité universelle",
    text:
      "Prothèses sensibles, interfaces pour toutes les façons de communiquer, villes pensées pour chacun : " +
      "ce qui était conçu pour quelques-uns s'est révélé bénéfique à tous. Le numérique devient enfin inclusif.",
    tags: ['Inclusion', 'Santé', 'Design universel'],
    accent: '#e87a7a',
    shape: 'dodeca',
    frieze: 'rings',
    model: null,
  },
  {
    id: 'etoiles',
    year: '2044',
    title: "Les Étoiles Rapprochées",
    subtitle: "Observatoire de la coopération spatiale",
    text:
      "Un télescope bâti par quarante pays a photographié des mondes lointains, et une station commune veille sur la Terre. " +
      "Regarder le ciel ensemble a appris aux nations à se regarder en face.",
    tags: ['Espace', 'Coopération', 'Science'],
    accent: '#a8a0f0',
    shape: 'sphere',
    frieze: 'stars',
    model: null,
  },
  {
    id: 'aube',
    year: '2046',
    title: "La Rotonde de l'Aube",
    subtitle: "Salle de la coopération retrouvée",
    text:
      "Vingt ans après, malgré les crises, l'Humanité a appris à décider ensemble. " +
      "Ce musée est sa dernière œuvre : un rappel que l'avenir se construit, une nuit après l'autre.",
    tags: ['Coopération', 'Résilience', 'Avenir'],
    accent: '#f3d98b',
    shape: 'sphere',
    frieze: 'dawn',
    model: null,
  },
]

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
