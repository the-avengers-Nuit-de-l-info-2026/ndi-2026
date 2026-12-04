// Configuration web Firebase du projet nuitdinfo-fce77.
// La clé d'API web est lue dans l'environnement de build (VITE_FIREBASE_API_KEY, voir .env.example) :
// elle n'est pas secrète (envoyée à chaque navigateur, la sécurité vient de firestore.rules),
// mais elle n'a pas sa place dans le code source.
const env = import.meta.env ?? {}

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: 'nuitdinfo-fce77.firebaseapp.com',
  projectId: 'nuitdinfo-fce77',
  storageBucket: 'nuitdinfo-fce77.firebasestorage.app',
  messagingSenderId: '623579392088',
  appId: env.VITE_FIREBASE_APP_ID || '1:623579392088:web:1c48746bf7e8a5ad7dc22d',
}

/** Sans clé, le musée fonctionne hors ligne : compteurs et mur des vœux sont masqués. */
export const isConfigured = (cfg = firebaseConfig) => Boolean(cfg.apiKey && cfg.projectId)
