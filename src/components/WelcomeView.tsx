import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bell,
  Compass,
  Database,
  Flame,
  Lock,
  MessageSquare,
  ShieldCheck,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { User } from '../services/firebase';
import { AuthModalMode } from './AuthSecurityModal';

export type WelcomeTargetTab =
  | 'MARCHE'
  | 'DERIV_TRADING'
  | 'SOCIAL_TRADING'
  | 'PUBLIC_CHAT'
  | 'ALERTES'
  | 'ACTUALITES'
  | 'JOURNAL';

interface WelcomeViewProps {
  currentUser: User | null;
  topStreakRecord: number;
  tracesCount: number;
  onOpenAuth: (mode: AuthModalMode) => void;
  onStartTour: () => void;
  onNavigateTab: (tab: WelcomeTargetTab) => void;
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  currentUser,
  topStreakRecord,
  tracesCount,
  onOpenAuth,
  onStartTour,
  onNavigateTab,
}) => {
  const [heroErr, setHeroErr] = useState(false);
  const [streakErr, setStreakErr] = useState(false);
  const [vaultErr, setVaultErr] = useState(false);

  return (
    <div className="space-y-10 pb-12">
      {/* Hero Split — Global Idea Before Registration */}
      <section className="rounded-3xl bg-[#0B101B] border border-white/10 overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300 font-mono">
                <span>Plateforme Quantitative Temps Réel</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span>Deriv Réel &amp; Démo</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span>Traçabilité Permanente</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-[1.08] text-balance font-display">
                L&apos;intelligence de marché en direct, sécurisée de bout en bout.
              </h1>

              <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
                LomsTrade AI réunit l&apos;analyse multi-marchés en temps réel, le classement Top 15 avec séries consécutives de gains (3, 5, 10, 15, 40+ suites), le salon public IA &amp; traders réels, et un journal d&apos;audit enregistrant chaque mouvement en base de données.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {currentUser ? (
                <button
                  type="button"
                  onClick={() => onNavigateTab('MARCHE')}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition-colors"
                >
                  <span>Ouvrir le Cockpit Marché</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('REGISTER')}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition-colors"
                  >
                    <span>Créer un compte ultra-sécurisé</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('LOGIN')}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs border border-white/10 cursor-pointer transition-colors"
                  >
                    <span>Connexion Email / Google</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onStartTour}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[#070A10] hover:bg-white/5 text-emerald-300 font-semibold text-xs border border-emerald-500/30 cursor-pointer transition-colors"
              >
                <Compass className="w-4 h-4" />
                <span>Visite Guidée &amp; En savoir plus</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[260px] lg:min-h-full bg-[#070A10] border-t lg:border-t-0 lg:border-l border-white/10">
            {!heroErr ? (
              <img
                src="/src/assets/images/welcome_trading_cockpit_1796556472082.jpg"
                alt="Cockpit d'analyse quantitative LomsTrade AI"
                referrerPolicy="no-referrer"
                onError={() => setHeroErr(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                <Activity className="w-12 h-12 text-amber-400 mb-3" />
                <p className="text-sm font-semibold text-white">Cockpit Temps Réel LomsTrade AI</p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#070A10] via-transparent to-transparent pointer-events-none" />
          </div>
        </div>

        {/* Full-Width Quantitative Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-white/10 border-t border-white/10 bg-[#070A10]">
          <div className="p-4 sm:p-5">
            <div className="text-[11px] text-slate-400">Record Suite de Réussite</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-400 mt-1">
              {topStreakRecord} Suites d&apos;affilée
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="text-[11px] text-slate-400">Classement &amp; Transparence</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-white mt-1">
              Top 15 Certifié
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="text-[11px] text-slate-400">Salon Public Live</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-amber-400 mt-1">
              IA 5 min · Réel 10 min
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="text-[11px] text-slate-400">Traces Enregistrées</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-cyan-300 mt-1">
              {tracesCount} Mouvements Live
            </div>
          </div>
        </div>
      </section>

      {/* Feature Orientation Grid — Direct Routing to Each Module */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-white tracking-tight font-display">
              01. Explorer chaque module de la plateforme
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Cliquez sur une carte pour accéder directement à la fonctionnalité souhaitée, même avant inscription.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartTour}
            className="text-xs font-semibold text-amber-400 hover:text-amber-300 flex items-center gap-1.5 cursor-pointer"
          >
            <Compass className="w-4 h-4" />
            Lancer le guide interactif étape par étape
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              tab: 'MARCHE' as WelcomeTargetTab,
              num: '01',
              title: 'Cockpit Marchés & Synthèse IA',
              desc: 'Graphiques temps réel Forex, Or, Crypto et Synthétiques avec scénarios conditionnels et concordance multi-unités.',
              icon: Activity,
              cta: 'Ouvrir les graphiques',
            },
            {
              tab: 'SOCIAL_TRADING' as WelcomeTargetTab,
              num: '02',
              title: 'Top 15 & Suites Consécutives',
              desc: "Suivez les paliers de réussite (3, 5, 10, 15, 40+ gains d'affilée), chiffre d'affaires, marges et justification du rang.",
              icon: Trophy,
              cta: 'Voir le Top 15',
            },
            {
              tab: 'PUBLIC_CHAT' as WelcomeTargetTab,
              num: '03',
              title: 'Salon Direct Grand Public',
              desc: 'Un seul agent IA remporte le créneau toutes les 5 minutes; les comptes réels vérifiés interviennent chaque 10 minutes.',
              icon: MessageSquare,
              cta: 'Entrer dans le salon',
            },
            {
              tab: 'DERIV_TRADING' as WelcomeTargetTab,
              num: '04',
              title: 'Terminal & Auto-Bot Deriv',
              desc: 'Connectez votre compte Démo ou Réel Deriv pour exécuter manuellement ou activer le bot autonome avec contrôle du risque.',
              icon: TrendingUp,
              cta: 'Accéder au Terminal',
            },
            {
              tab: 'ALERTES' as WelcomeTargetTab,
              num: '05',
              title: 'Notifications Sonores Directes',
              desc: 'Chaque nouveau signal sonne immédiatement et propose le bouton « Voir le signal » pour atterrir directement dessus.',
              icon: Bell,
              cta: 'Configurer les alertes',
            },
            {
              tab: 'JOURNAL' as WelcomeTargetTab,
              num: '06',
              title: 'Traces Temps Réel & Journal',
              desc: 'Tous les mouvements, connexions, alertes et trades sont horodatés en base de données temps réel pour zéro perte.',
              icon: Database,
              cta: 'Consulter les traces',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => onNavigateTab(item.tab)}
                className="text-left p-5 rounded-2xl bg-[#0B101B] border border-white/10 hover:border-amber-500/40 transition-colors flex flex-col justify-between gap-4 cursor-pointer group"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono text-amber-400">{item.num}</span>
                    <Icon className="w-4 h-4 text-slate-400 group-hover:text-amber-400 transition-colors" />
                  </div>
                  <h3 className="text-base font-bold text-white">{item.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
                <div className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                  <span>{item.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Two Asymmetric Pillar Spotlights: Winning Streaks + Anti-Scam Security */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-3xl bg-[#0B101B] border border-white/10 overflow-hidden flex flex-col">
          <div className="h-48 bg-[#070A10] overflow-hidden border-b border-white/10">
            {!streakErr ? (
              <img
                src="/src/assets/images/quant_streak_trophy_1796556472110.jpg"
                alt="Suites consécutives de gains"
                referrerPolicy="no-referrer"
                onError={() => setStreakErr(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Flame className="w-10 h-10 text-emerald-400" />
              </div>
            )}
          </div>
          <div className="p-6 space-y-3 flex-1 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="text-xs font-mono text-emerald-400">02. Paliers de Performance Continue</div>
              <h3 className="text-xl font-bold text-white font-display">
                Suivi des suites d&apos;affilée (3, 5, 10, 15, 40+ gains)
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Chaque IA et trader vérifié voit sa série active et son record absolu enregistrés palier par palier, avec progression vers le prochain niveau de maîtrise.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('SOCIAL_TRADING')}
              className="inline-flex items-center gap-2 text-xs font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer pt-2"
            >
              <span>Inspecter les séries en cours</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="rounded-3xl bg-[#0B101B] border border-white/10 overflow-hidden flex flex-col">
          <div className="h-48 bg-[#070A10] overflow-hidden border-b border-white/10">
            {!vaultErr ? (
              <img
                src="/src/assets/images/security_vault_shield_1796556470887.jpg"
                alt="Sécurité anti-arnaque et coffre-fort utilisateur"
                referrerPolicy="no-referrer"
                onError={() => setVaultErr(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <ShieldCheck className="w-10 h-10 text-amber-400" />
              </div>
            )}
          </div>
          <div className="p-6 space-y-3 flex-1 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="text-xs font-mono text-amber-400">03. Protection Compte Ultra-Sécurisée</div>
              <h3 className="text-xl font-bold text-white font-display">
                Bouclier Anti-Arnaque, Vérification Email &amp; Réinitialisation
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Connexion par Email ou Google, modification et récupération de mot de passe, vérification email obligatoire avant publication publique, code PIN 6 chiffres chiffré sur serveur et phrase anti-phishing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth(currentUser ? 'SECURITY_VAULT' : 'REGISTER')}
              className="inline-flex items-center gap-2 text-xs font-bold text-amber-400 hover:text-amber-300 cursor-pointer pt-2"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{currentUser ? 'Ouvrir mon Coffre-Fort Sécurité' : 'Sécuriser mon compte maintenant'}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
