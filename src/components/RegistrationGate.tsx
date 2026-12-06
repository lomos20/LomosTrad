import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Lock, LoaderCircle, UserRoundPlus } from 'lucide-react';
import { onAuthStateChanged, auth, type User } from '../services/firebase';
import { AuthSecurityModal } from './AuthSecurityModal';

const App = lazy(() => import('../App'));

export function RegistrationGate() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() =>
    onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    }), []);

  if (!authReady) {
    return (
      <main className="min-h-screen bg-[#070A10] text-slate-100 flex items-center justify-center">
        <LoaderCircle className="w-7 h-7 animate-spin text-amber-400" aria-label="Chargement" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen bg-[#070A10] text-slate-100 flex items-center justify-center p-5">
        <section className="w-full max-w-xl rounded-3xl border border-white/10 bg-[#0B101B] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/10 text-amber-300">
            <Lock className="h-7 w-7" />
          </div>
          <p className="mb-2 flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-300">
            <UserRoundPlus className="h-4 w-4" /> Accès réservé aux membres
          </p>
          <h1 className="text-3xl font-extrabold text-white">Bienvenue sur LomsTrade AI</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-300">
            Créez un compte ou connectez-vous pour accéder aux marchés, signaux, analyses, salon et autres contenus de la plateforme.
          </p>
          <p className="mt-5 text-xs text-slate-500">Aucun contenu de trading n’est affiché avant l’authentification.</p>
          <AuthSecurityModal open initialMode="REGISTER" currentUser={null} onClose={() => undefined} />
        </section>
      </main>
    );
  }

  return (
    <Suspense fallback={<main className="min-h-screen bg-[#070A10]" />}>
      <App />
    </Suspense>
  );
}
