// Configuração do Firebase (Firestore) do app Ritmo.
// Armazena a sincronização de dados (tarefas, finanças, saúde, estudos).
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyA3ig3iinOM2MDbqGmSyw-SCe10V0qijjE",
  authDomain: "ritmo-fb9fe.firebaseapp.com",
  projectId: "ritmo-fb9fe",
  storageBucket: "ritmo-fb9fe.firebasestorage.app",
  messagingSenderId: "517197139528",
  appId: "1:517197139528:web:2d6c295835c5a56f53d27d",
  measurementId: "G-ZBCXVDVVL8",
  // IA (híbrido): as funções de IA continuam no Supabase (plano Spark do
  // Firebase não permite Cloud Functions). Só as URLs das Edge Functions.
  ai: {
    url: "https://oosoumjvauxgwzrzbllw.supabase.co"
  }
};