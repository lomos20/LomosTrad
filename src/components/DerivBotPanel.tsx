import React, {useState, useEffect, useRef} from 'react';
import {
  Bot,
  Play,
  Pause,
  Sliders,
  Activity,
  TrendingUp,
  TrendingDown,
  Wallet,
  Scissors,
  Radar,
  Globe,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  Lock,
  AlertOctagon,
  Flame,
  Database,
  Gauge,
  Zap,
} from 'lucide-react';
import {
  DerivAssetCategory,
  derivClient,
  DerivAuthorizeInfo,
  POPULAR_DERIV_SYMBOLS,
} from '../services/derivWsClient';
import {
  autonomousTrader,
  AutonomousConfig,
  AutonomousEngineState,
  MarketCategoryFilter,
  RiskProfileType,
} from '../services/autonomousTrader';
import {BotStrategyType} from '../services/botAnalysisEngine';
import {marketMemory} from '../services/marketMemoryEngine';
import {ALL_99_MODELS} from '../services/tradingModelsRegistry';
import {PerformanceAnalyticsPanel} from './PerformanceAnalyticsPanel';

const CATEGORY_BADGE: Record<DerivAssetCategory, { label: string; cls: string }> = {
  FOREX: { label: 'FOREX', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  COMMODITIES: { label: 'OR / MÉTAL', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  CRYPTO: { label: 'CRYPTO', cls: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
  INDICES: { label: 'INDICE', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  SYNTHETIC: { label: 'SYNTH', cls: 'bg-teal-500/15 text-teal-300 border-teal-500/30' },
};

export const DerivBotPanel: React.FC = () => {
  const [auth, setAuth] = useState<DerivAuthorizeInfo>(derivClient.getAuthInfo());
  const [engine, setEngine] = useState<AutonomousEngineState>(() => autonomousTrader.getState());
  const [showAllRadar, setShowAllRadar] = useState(false);

  // Local editable inputs for custom % values ("5%, 3%, 72% ou autres")
  const [customRiskInput, setCustomRiskInput] = useState<string>(() => String(autonomousTrader.getState().config.riskPercent));
  const [customConfInput, setCustomConfInput] = useState<string>(() => String(autonomousTrader.getState().config.minConfidence));
  const [customSessionSlInput, setCustomSessionSlInput] = useState<string>(() => String(autonomousTrader.getState().config.sessionStopLossPct));
  const [justAppliedBanner, setJustAppliedBanner] = useState<string | null>(null);
  const appliedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [customMaxLossUsdInput, setCustomMaxLossUsdInput] = useState<string>(
    () => String(autonomousTrader.getState().config.maxSessionLossUsd || 10)
  );
  const [isEmergencyRunning, setIsEmergencyRunning] = useState(false);
  const [memoryStats, setMemoryStats] = useState(() => marketMemory.getGlobalStats());

  useEffect(() => {
    autonomousTrader.init();
    const unsubAuth = derivClient.onAuthChange((newAuth) => {
      if (newAuth) setAuth(newAuth);
    });
    const unsubAuto = autonomousTrader.subscribe((next) => {
      setEngine(next);
      setCustomRiskInput(String(next.config.riskPercent));
      setCustomConfInput(String(next.config.minConfidence));
      setCustomSessionSlInput(String(next.config.sessionStopLossPct));
      setCustomMaxLossUsdInput(String(next.config.maxSessionLossUsd || 10));
    });
    const unsubMem = marketMemory.subscribe(() => {
      setMemoryStats(marketMemory.getGlobalStats());
    });
    return () => {
      unsubAuth();
      unsubAuto();
      unsubMem();
      if (appliedTimerRef.current) clearTimeout(appliedTimerRef.current);
    };
  }, []);

  const applyRuleUpdate = (patch: Partial<AutonomousConfig>, label: string) => {
    autonomousTrader.updateConfig(patch);
    setJustAppliedBanner(label);
    if (appliedTimerRef.current) clearTimeout(appliedTimerRef.current);
    appliedTimerRef.current = setTimeout(() => setJustAppliedBanner(null), 3200);
  };

  const commitCustomRisk = () => {
    const parsed = Number(customRiskInput.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      applyRuleUpdate({ riskPercent: parsed }, `Mise ajustée à ${Math.min(20, Math.max(0.5, parsed)).toFixed(1)}%`);
    } else {
      setCustomRiskInput(String(engine.config.riskPercent));
    }
  };

  const commitCustomConfidence = () => {
    const parsed = Number(customConfInput.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      const clamped = Math.round(Math.min(95, Math.max(55, parsed)));
      applyRuleUpdate({ minConfidence: clamped }, `Concordance min ajustée à ≥ ${clamped}%`);
    } else {
      setCustomConfInput(String(engine.config.minConfidence));
    }
  };

  const commitCustomSessionSl = () => {
    const parsed = Number(customSessionSlInput.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      const clamped = Math.round(Math.min(50, Math.max(5, parsed)));
      applyRuleUpdate({ sessionStopLossPct: clamped }, `Stop-Loss session ajusté à -${clamped}%`);
    } else {
      setCustomSessionSlInput(String(engine.config.sessionStopLossPct));
    }
  };

  const commitCustomMaxLossUsd = () => {
    const parsed = Number(customMaxLossUsdInput.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      const clamped = Math.round(Math.min(500, Math.max(2, parsed)));
      applyRuleUpdate({ maxSessionLossUsd: clamped }, `Stop session USD max fixé à -$${clamped}`);
    } else {
      setCustomMaxLossUsdInput(String(engine.config.maxSessionLossUsd || 10));
    }
  };

  const handleEmergencyStop = async () => {
    setIsEmergencyRunning(true);
    try {
      const res = await autonomousTrader.emergencyStopAll();
      setJustAppliedBanner(res.message);
      if (appliedTimerRef.current) clearTimeout(appliedTimerRef.current);
      appliedTimerRef.current = setTimeout(() => setJustAppliedBanner(null), 4000);
    } finally {
      setIsEmergencyRunning(false);
    }
  };

  const setRiskPreset = (preset: 'AUTO_ADAPTIVE' | 'CONSERVATIVE' | 'BALANCED' | 'FERRARI_SNIPER') => {
    if (preset === 'AUTO_ADAPTIVE') {
      applyRuleUpdate(
        {
          riskProfile: 'AUTO_ADAPTIVE',
          riskPercent: 1.5,
          minConfidence: 78,
          maxOpenPositions: 1,
          maxLossStreak: 2,
          sessionStopLossPct: 8,
          maxSessionLossUsd: 10,
        },
        'Profil 100% Automatique & Adaptatif activé (Ferrari Sniper déverrouillé sur A+)'
      );
    } else if (preset === 'CONSERVATIVE') {
      applyRuleUpdate(
        {
          riskProfile: 'CONSERVATIVE',
          riskPercent: 1.0,
          minConfidence: 82,
          maxOpenPositions: 1,
          maxLossStreak: 2,
          sessionStopLossPct: 8,
          maxSessionLossUsd: 10,
        },
        'Profil Ultra-Prudent (Anti-Perte) activé'
      );
    } else if (preset === 'BALANCED') {
      applyRuleUpdate(
        {
          riskProfile: 'BALANCED',
          riskPercent: 1.5,
          minConfidence: 78,
          maxOpenPositions: 1,
          maxLossStreak: 2,
          sessionStopLossPct: 10,
          maxSessionLossUsd: 15,
        },
        'Profil Équilibré activé'
      );
    } else if (preset === 'FERRARI_SNIPER') {
      applyRuleUpdate(
        {
          riskProfile: 'FERRARI_SNIPER',
          riskPercent: 4.5,
          minConfidence: 85,
          maxOpenPositions: 1,
          maxLossStreak: 2,
          sessionStopLossPct: 15,
          maxSessionLossUsd: 25,
        },
        'Mode Ferrari Sniper (Risque Élevé & R:R 1:3.6) activé !'
      );
    }
  };

  const isReal = derivClient.isRealAccount();
  const isLiveSynced = derivClient.isLiveSyncedWithDeriv();
  const {
    config,
    engineStatus,
    statusMessage,
    is247FallbackActive,
    realMinBalanceUsd,
    stakeCalc,
    activePositions,
    activeOpenMarketCount,
    closedMarketPositionsCount,
    remainingOpenSlots,
    maxOpenPositions,
    watchlist,
    discoveredSymbols,
    categoryCounts,
    macroPulse,
    totalOpenRiskUsd,
    totalOpenRiskPct,
    logs,
    sessionPnL,
    winsCount,
    lossCount,
    consecutiveLosses,
    tradesCount,
  } = engine;

  const visibleWatchlist = showAllRadar ? watchlist : watchlist.slice(0, 10);
  const selectableSymbols =
    discoveredSymbols.length > 0
      ? discoveredSymbols
      : POPULAR_DERIV_SYMBOLS.map((s) => ({
          symbol: s.symbol,
          displayName: s.displayName,
          category: s.category,
        }));

  const winRate = winsCount + lossCount > 0 ? ((winsCount / (winsCount + lossCount)) * 100).toFixed(0) : '0';
  const maxCumulativeExposureUsd = Number((stakeCalc.stake * maxOpenPositions).toFixed(2));
  const maxCumulativeRiskPct = Number((config.riskPercent * maxOpenPositions).toFixed(1));
  const sessionStopLossUsd = Number(((Math.max(0, stakeCalc.balance) * config.sessionStopLossPct) / 100).toFixed(2));
  const macroBoost = macroPulse?.globalRiskLevel === 'ELEVATED_CAUTION' ? 7 : 0;
  const effectiveMinConfidence = Math.min(96, config.minConfidence + macroBoost);

  const statusPill = (() => {
    switch (engineStatus) {
      case 'IN_POSITION':
        return { label: 'POSITION EN COURS', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
      case 'SCANNING':
        return { label: 'SCAN AUTONOME ACTIF', cls: 'bg-teal-500/20 text-teal-300 border-teal-500/40' };
      case 'COOLDOWN':
        return { label: `PAUSE POST-TRADE (${engine.cooldownLeftSec}s)`, cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
      case 'WAITING_CONNECT':
        return { label: 'CONNEXION DERIV…', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
      case 'BLOCKED_BALANCE':
        return {
          label:
            isReal && stakeCalc.balance < realMinBalanceUsd
              ? `RÉEL EN VEILLE (< $${realMinBalanceUsd})`
              : `SOLDE INSUFFISANT (${config.riskPercent}%)`,
          cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
        };
      default:
        return { label: 'EN PAUSE', cls: 'bg-slate-700/40 text-slate-300 border-slate-600' };
    }
  })();

  return (
    <div className="space-y-4">
      {/* Top Autonomous Engine Header */}
      <div className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className={`p-3 rounded-2xl ${config.autoEnabled ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40 animate-pulse' : 'bg-[#14233D] text-slate-400'}`}>
            <Bot className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-white">Moteur Autonome 24/7</h2>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${statusPill.cls}`}>
                {statusPill.label}
              </span>
              <span className="px-2 py-0.5 rounded border bg-sky-500/15 text-sky-300 border-sky-500/30 text-[10px] font-mono font-bold">
                POSITIONS {activeOpenMarketCount}/{maxOpenPositions} MAX ({remainingOpenSlots} DISPO)
              </span>
              {closedMarketPositionsCount > 0 && (
                <span className="px-2 py-0.5 rounded border bg-amber-500/15 text-amber-300 border-amber-500/35 text-[10px] font-mono font-bold">
                  {closedMarketPositionsCount} EN FERMETURE (COMPTE 0)
                </span>
              )}
              {is247FallbackActive && (
                <span className="px-2 py-0.5 rounded border bg-amber-500/15 text-amber-300 border-amber-500/30 text-[10px] font-mono font-bold">
                  RELAIS 24/7 ACTIF
                </span>
              )}
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                isReal ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
              }`}>
                {isReal ? `Réel (${auth.loginid})` : isLiveSynced ? `Démo Deriv (${auth.loginid})` : 'Démo Local'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {statusMessage}
            </p>
          </div>
        </div>

        {/* Autonomous Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {config.autoEnabled ? (
            <button
              type="button"
              onClick={() => autonomousTrader.updateConfig({ autoEnabled: false })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#14233D] hover:bg-rose-500/20 border border-[#1A2942] hover:border-rose-500/40 text-slate-200 hover:text-rose-300 font-semibold text-xs transition-colors min-h-[40px] cursor-pointer"
            >
              <Pause className="w-4 h-4" />
              <span>Mettre en pause</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => autonomousTrader.resetStreakAndResume()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs shadow-lg transition-colors min-h-[40px] cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Réactiver l&apos;Auto-Trading</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleEmergencyStop}
            disabled={isEmergencyRunning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/50 text-rose-300 hover:text-white font-bold text-xs transition-colors min-h-[40px] cursor-pointer"
            title="Clôture immédiatement tous les ordres ouverts sur Deriv et neutralise l'auto-trading"
          >
            <AlertOctagon className="w-4 h-4 text-rose-400" />
            <span>{isEmergencyRunning ? 'Arrêt en cours…' : 'Arrêt d’Urgence'}</span>
          </button>
        </div>
      </div>

      {/* Defensive Anti-Loss Shield Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0B1A28] via-[#0D2235] to-[#0A1826] border border-teal-500/35 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-500/20 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-teal-500/20 text-teal-300 border border-teal-500/40">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">Discipline de Trading & Bouclier Anti-Perte Actif</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-500/20 text-teal-300 border border-teal-500/40 font-mono">
                  {config.riskProfile === 'AUTO_ADAPTIVE'
                    ? '100% AUTOMATIQUE & ADAPTATIF'
                    : config.riskProfile === 'FERRARI_SNIPER'
                    ? '🏎️ MODE FERRARI SNIPER'
                    : config.riskProfile === 'CONSERVATIVE'
                    ? 'PROFIL ULTRA-PRUDENT'
                    : config.riskProfile === 'BALANCED'
                    ? 'PROFIL ÉQUILIBRÉ'
                    : 'PROFIL PERSONNALISÉ'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                La méthode d’analyse et de trading s'adapte en temps réel aux actifs (Forex, Or, Synthétiques, Crypto) et aux jours (Samedi/Week-end) avec consensus sur 99 modèles et mémoire empirique continue.
              </p>
            </div>
          </div>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-1.5 ml-auto">
            <span className="text-[11px] font-medium text-slate-400 mr-1">Profil :</span>
            <button
              type="button"
              onClick={() => setRiskPreset('AUTO_ADAPTIVE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                config.riskProfile === 'AUTO_ADAPTIVE'
                  ? 'bg-teal-500 text-slate-950 font-bold shadow'
                  : 'bg-[#14233D] text-slate-300 hover:text-white border border-[#1A2942]'
              }`}
              title="Gère automatiquement la prudence et passe en mode Ferrari Sniper sur signal d’élite A+"
            >
              ⚡ 100% Auto-Adaptatif
            </button>
            <button
              type="button"
              onClick={() => setRiskPreset('CONSERVATIVE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                config.riskProfile === 'CONSERVATIVE'
                  ? 'bg-teal-500 text-slate-950 font-bold shadow'
                  : 'bg-[#14233D] text-slate-300 hover:text-white border border-[#1A2942]'
              }`}
            >
              Ultra-Prudent
            </button>
            <button
              type="button"
              onClick={() => setRiskPreset('BALANCED')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                config.riskProfile === 'BALANCED'
                  ? 'bg-teal-500 text-slate-950 font-bold shadow'
                  : 'bg-[#14233D] text-slate-300 hover:text-white border border-[#1A2942]'
              }`}
            >
              Équilibré
            </button>
            <button
              type="button"
              onClick={() => setRiskPreset('FERRARI_SNIPER')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                config.riskProfile === 'FERRARI_SNIPER'
                  ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-slate-950 shadow-lg'
                  : 'bg-rose-500/15 text-rose-300 hover:text-white border border-rose-500/30'
              }`}
              title="No risk no Ferrari : mise et multiplicateur élevés sur confluence A+ stricte"
            >
              🏎️ Ferrari Sniper
            </button>
          </div>
        </div>

        {/* 4 Pillars of Capital Protection */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-0.5">
          <div className="p-2.5 rounded-xl bg-[#060B16]/80 border border-[#1A2942] space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-teal-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
              <span>Confluence M5 + M1</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              M5 est l'unité mère obligatoire. Aucun ordre ne peut être pris contre la tendance M5 ni pendant un range indécis.
            </p>
          </div>

          <div className="p-2.5 rounded-xl bg-[#060B16]/80 border border-[#1A2942] space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-teal-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
              <span>Filtre Anti-Range ADX</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              ADX ≥ 20 obligatoire sur bougies clôturées. Les faux départs et marchés plats sont automatiquement rejetés.
            </p>
          </div>

          <div className="p-2.5 rounded-xl bg-[#060B16]/80 border border-[#1A2942] space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-teal-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
              <span>Levier Calibré (x20–x40)</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Multiplicateurs abaissés pour donner de l’espace au cours et ne plus subir de stop-loss sur de simples bruits de spread.
            </p>
          </div>

          <div className="p-2.5 rounded-xl bg-[#060B16]/80 border border-[#1A2942] space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-teal-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
              <span>Quarantaine & Anti-Revenge</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Quarantaine de 3 min sur l'actif perdant, pause de sécurité de 60s et réduction défensive de mise de 40%.
            </p>
          </div>
        </div>
      </div>

      {/* Real-Time Continuous Market Memory & 99 Models Station */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0E1726] via-[#101F33] to-[#0D1828] border border-indigo-500/30 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-500/20 pb-2.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">Mémoire Continue du Marché & Consensus 99 Modèles</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-mono">
                  100% AUTOMATIQUE 24/7
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Chaque montée et descente est enregistrée en continu (IndexedDB) pour bâtir l’historique des mouvements sans se perdre dans la direction.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#08101E] border border-indigo-500/30 font-mono text-xs text-indigo-300">
              <Activity className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
              <span>{memoryStats.totalRecorded} mouvements captés</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#08101E] border border-teal-500/30 font-mono text-xs text-teal-300">
              <Zap className="w-3.5 h-3.5 text-teal-400" />
              <span>99 Modèles Actifs</span>
            </div>
          </div>
        </div>

        {/* Real-Time Diagnostics & Asset Formula Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          {/* Active Asset Formula */}
          <div className="p-3 rounded-xl bg-[#070D18] border border-[#1A2942] space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
              <Gauge className="w-4 h-4 text-sky-400" />
              <span>Formule d’Actif Adaptative</span>
            </div>
            <div className="text-[11px] text-slate-200 font-mono truncate" title={engine.bestSignal?.evaluation.assetFormula || 'Détection automatique en cours...'}>
              {engine.bestSignal?.evaluation.assetFormula || 'Forex · Or/Commodities · Synthétiques · Crypto'}
            </div>
            <p className="text-[10px] text-slate-400">
              Pips/spreads ajustés sur Forex, zones d’accumulation sur l’Or, cycles 24/7 et vélocité sur Synthétiques.
            </p>
          </div>

          {/* Real-time 99 Models Consensus */}
          <div className="p-3 rounded-xl bg-[#070D18] border border-[#1A2942] space-y-1.5">
            <div className="flex items-center justify-between gap-1 text-xs font-bold text-teal-300">
              <span className="flex items-center gap-1.5">
                <Radar className="w-4 h-4 text-teal-400" />
                <span>Consensus Quantitatif</span>
              </span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-500/15 border border-teal-500/30">
                {engine.bestSignal?.evaluation.consensus?.dominantCluster || 'Alignement M5/M1'}
              </span>
            </div>
            <div className="text-[11px] text-slate-300 font-mono">
              {engine.bestSignal?.evaluation.consensus?.summary || `${ALL_99_MODELS.length} modèles prêts, micro-ticks & bougies analysés.`}
            </div>
            <p className="text-[10px] text-slate-400">
              Clusters : Samedi & Week-end, Synthétiques, Price Action, Ticks, Digits, Volatilité & Risk.
            </p>
          </div>

          {/* Ferrari Sniper Mode Status */}
          <div className={`p-3 rounded-xl border space-y-1.5 ${
            engine.bestSignal?.evaluation.riskPlan.setupType === 'FERRARI_SNIPER' || engine.bestSignal?.evaluation.riskPlan.isFerrariUnlocked
              ? 'bg-gradient-to-br from-amber-500/20 to-rose-500/20 border-amber-500/50'
              : 'bg-[#070D18] border-[#1A2942]'
          }`}>
            <div className="flex items-center justify-between gap-1 text-xs font-bold">
              <span className="flex items-center gap-1.5 text-amber-300">
                <Flame className="w-4 h-4 text-amber-400" />
                <span>Mode Ferrari Sniper (No Risk No Ferrari)</span>
              </span>
              <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                engine.bestSignal?.evaluation.riskPlan.setupType === 'FERRARI_SNIPER'
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200 animate-pulse'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}>
                {engine.bestSignal?.evaluation.riskPlan.setupType === 'FERRARI_SNIPER' ? 'DÉCLENCHÉ' : 'EN VEILLE A+'}
              </span>
            </div>
            <div className="text-[11px] text-slate-200 leading-snug">
              {engine.bestSignal?.evaluation.riskPlan.setupType === 'FERRARI_SNIPER'
                ? engine.bestSignal.evaluation.reason
                : 'Mises et leviers augmentés réservés aux confluences d’élite (≥ 88% avec R:R asymétrique 1:3.6).'}
            </div>
            <p className="text-[10px] text-slate-400">
              Protection Breakeven automatique activée dès +25% de gain pour verrouiller le risque zéro.
            </p>
          </div>
        </div>
      </div>

      {/* Dynamic Balance % Calculation + Real Account $10 Threshold Strip */}
      <div className={`rounded-2xl bg-gradient-to-r from-[#0D1829] to-[#0B1E2E] border p-4 flex flex-wrap items-center justify-between gap-4 ${
        isReal && stakeCalc.balance < realMinBalanceUsd ? 'border-amber-500/40' : 'border-teal-500/30'
      }`}>
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-300">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
              <span>Dimensionnement Dynamique ({config.riskPercent}% du solde en temps réel)</span>
              {isReal && (
                <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${
                  stakeCalc.balance >= realMinBalanceUsd
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}>
                  Seuil Réel Auto : ${realMinBalanceUsd} USD min
                </span>
              )}
            </div>
            <div className="text-xs text-slate-300 font-mono mt-0.5">
              {stakeCalc.formulaLabel} USD
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {isReal
                ? `Compte Réel : prise de position 100% automatique dès $${realMinBalanceUsd}.00 USD (en veille si < $${realMinBalanceUsd}.00, reprise automatique dès retour à $${realMinBalanceUsd}.00+).`
                : `Recalculé automatiquement avant chaque trade selon votre règle active de ${config.riskPercent}% et votre solde live.`}
            </div>
          </div>
        </div>

        <div className={`px-3 py-1.5 rounded-xl border font-mono text-xs font-bold ${
          stakeCalc.canTrade
            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
            : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
        }`}>
          {stakeCalc.canTrade
            ? `Mise prête : $${stakeCalc.stake.toFixed(2)} USD`
            : isReal && stakeCalc.balance < realMinBalanceUsd
            ? `En veille ($${stakeCalc.balance.toFixed(2)} < $${realMinBalanceUsd}.00)`
            : `Bloqué (< $${stakeCalc.minRequiredStake.toFixed(2)} min)`}
        </div>
      </div>

      {/* PRIORITY SECTION: Règles d'Exécution & Gestion du Risque + Moteur d'Analyse */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Autonomous Risk & Execution Controls (7 cols — Prominent First) */}
        <div className="lg:col-span-7 rounded-2xl bg-gradient-to-br from-[#0D1829] via-[#0D1829] to-[#0A1E2D] border-2 border-teal-500/45 p-4 space-y-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-teal-500/20 border border-teal-500/40 text-teal-300">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  Règles d&apos;Exécution &amp; Gestion du Risque
                </h3>
                <p className="text-[11px] text-teal-300/90">
                  Centre de contrôle prioritaire : chaque réglage pilote immédiatement vos mises, entrées et disjoncteurs.
                </p>
              </div>
            </div>

            {justAppliedBanner ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {justAppliedBanner}
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-lg bg-teal-500/15 border border-teal-500/35 text-teal-300 text-[10px] font-mono font-bold">
                EN VIGUEUR EN DIRECT
              </span>
            )}
          </div>

          {/* Active Rules Live Impact Strip */}
          <div className="flex flex-wrap items-center gap-1.5 p-2.5 rounded-xl bg-[#060B16] border border-teal-500/30 font-mono text-[11px]">
            <span className="px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 font-bold">
              Mise : {config.riskPercent}% (${stakeCalc.stake.toFixed(2)})
            </span>
            <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 font-bold">
              Concordance : ≥ {effectiveMinConfidence}%{macroBoost > 0 ? ` (${config.minConfidence}%+${macroBoost}% macro)` : ''}
            </span>
            <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-bold">
              Exposition max : {maxOpenPositions} pos (~${maxCumulativeExposureUsd.toFixed(2)} / {maxCumulativeRiskPct}%)
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-bold">
              Stop série : {config.maxLossStreak} pertes
            </span>
            <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 font-bold">
              Stop session : -{config.sessionStopLossPct}% (-${sessionStopLossUsd.toFixed(2)})
            </span>
          </div>

          {/* Why this menu is crucial */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            <div className="p-2.5 rounded-xl bg-[#060B16]/90 border border-[#1A2942]">
              <div className="font-bold text-teal-300 mb-0.5">1. Risque / Position (%)</div>
              <p className="text-slate-400 leading-snug">
                Fixe la mise exacte de chaque trade ({config.riskPercent}% = <strong className="text-white">${stakeCalc.stake.toFixed(2)}</strong>) et évite de surexposer votre solde.
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-[#060B16]/90 border border-[#1A2942]">
              <div className="font-bold text-sky-300 mb-0.5">2. Concordance Min (%)</div>
              <p className="text-slate-400 leading-snug">
                Filtre la sélectivité de l&apos;IA : à <strong className="text-white">≥ {config.minConfidence}%</strong>, tout signal plus faible reste en <strong className="text-slate-200">ATTENTE</strong>.
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-[#060B16]/90 border border-[#1A2942]">
              <div className="font-bold text-rose-300 mb-0.5">3. Disjoncteurs Capital</div>
              <p className="text-slate-400 leading-snug">
                Met le bot en pause si <strong className="text-white">{config.maxLossStreak}</strong> pertes d&apos;affilée ou <strong className="text-white">-{config.sessionStopLossPct}%</strong> de perte session.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Balance Risk % with Presets + Custom Input */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-teal-500/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-slate-200">
                  Fraction du solde par position :
                </label>
                <span className="text-[11px] font-mono font-bold text-teal-300">
                  {config.riskPercent}% = ${stakeCalc.stake.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {[0.5, 1, 1.5, 2, 3].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyRuleUpdate({ riskPercent: pct }, `Mise définie à ${pct}%`)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
                      config.riskPercent === pct
                        ? 'bg-teal-500 text-slate-950 shadow'
                        : 'bg-[#0D1829] text-slate-300 hover:text-white border border-[#1A2942]'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-[10px] text-slate-400 shrink-0">Personnalisé (0.5–20%) :</span>
                <div className="flex items-center gap-1 ml-auto">
                  <input
                    type="number"
                    min="0.5"
                    max="20"
                    step="0.5"
                    value={customRiskInput}
                    onChange={(e) => setCustomRiskInput(e.target.value)}
                    onBlur={commitCustomRisk}
                    onKeyDown={(e) => e.key === 'Enter' && commitCustomRisk()}
                    aria-label="Fraction du solde personnalisée en pourcentage"
                    className="w-16 px-2 py-1 rounded-lg bg-[#0D1829] border border-[#1A2942] focus:border-teal-400 text-xs font-mono font-bold text-white text-right outline-none"
                  />
                  <span className="text-xs font-mono text-slate-400">%</span>
                  <button
                    type="button"
                    onClick={commitCustomRisk}
                    className="px-2 py-1 rounded-lg bg-teal-500/20 hover:bg-teal-500/35 border border-teal-500/40 text-teal-300 text-[10px] font-bold cursor-pointer"
                  >
                    OK
                  </button>
                </div>
              </div>
            </div>

            {/* Min Confidence % (ALWAYS visible, even in SINGLE_ASSET) + Custom Input */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-sky-500/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-slate-200">
                  Exigence de concordance min :
                </label>
                <span className="text-[11px] font-mono font-bold text-sky-300">
                  ≥ {config.minConfidence}%{macroBoost > 0 ? ` (+${macroBoost}% macro)` : ''}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {[72, 78, 80, 85, 90].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => applyRuleUpdate({ minConfidence: c }, `Concordance min définie à ≥ ${c}%`)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
                      config.minConfidence === c
                        ? 'bg-sky-400 text-slate-950 shadow'
                        : 'bg-[#0D1829] text-slate-300 hover:text-white border border-[#1A2942]'
                    }`}
                  >
                    {c}%
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-[10px] text-slate-400 shrink-0">Personnalisé (55–95%) :</span>
                <div className="flex items-center gap-1 ml-auto">
                  <input
                    type="number"
                    min="55"
                    max="95"
                    step="1"
                    value={customConfInput}
                    onChange={(e) => setCustomConfInput(e.target.value)}
                    onBlur={commitCustomConfidence}
                    onKeyDown={(e) => e.key === 'Enter' && commitCustomConfidence()}
                    aria-label="Concordance minimale personnalisée en pourcentage"
                    className="w-16 px-2 py-1 rounded-lg bg-[#0D1829] border border-[#1A2942] focus:border-sky-400 text-xs font-mono font-bold text-white text-right outline-none"
                  />
                  <span className="text-xs font-mono text-slate-400">%</span>
                  <button
                    type="button"
                    onClick={commitCustomConfidence}
                    className="px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-500/40 text-sky-300 text-[10px] font-bold cursor-pointer"
                  >
                    OK
                  </button>
                </div>
              </div>
            </div>

            {/* Execution Instrument */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-[#1A2942] space-y-1.5">
              <label className="text-[11px] font-medium text-slate-300">
                Type de contrat autonome :
              </label>
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'MULTIPLIER_SL_TP', label: 'Multipliers (SL/TP)' },
                  { id: 'RISE_FALL_OPTIONS', label: 'Options' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      applyRuleUpdate(
                        { executionMode: m.id as AutonomousEngineState['config']['executionMode'] },
                        `Contrat : ${m.label}`
                      )
                    }
                    className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                      config.executionMode === m.id
                        ? 'bg-teal-500 text-slate-950'
                        : 'bg-[#0D1829] text-slate-300 hover:text-white border border-[#1A2942]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Market Scan Scope */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-[#1A2942] space-y-1.5">
              <label className="text-[11px] font-medium text-slate-300">
                Périmètre d&apos;opportunités :
              </label>
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'MULTI_ASSET', label: 'Multi-Actifs (Auto)' },
                  { id: 'SINGLE_ASSET', label: 'Actif ciblé' },
                ].map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() =>
                      applyRuleUpdate(
                        { scanMode: sc.id as AutonomousEngineState['config']['scanMode'] },
                        `Périmètre : ${sc.label}`
                      )
                    }
                    className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                      config.scanMode === sc.id
                        ? 'bg-teal-500 text-slate-950'
                        : 'bg-[#0D1829] text-slate-300 hover:text-white border border-[#1A2942]'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Single Asset Selector (shown cleanly without hiding minConfidence) */}
            {config.scanMode === 'SINGLE_ASSET' && (
              <div className="sm:col-span-2 p-3 rounded-xl bg-[#060B16] border border-teal-500/30 space-y-1.5">
                <label className="text-[11px] font-medium text-teal-300">
                  Actif ciblé ({selectableSymbols.length} disponibles) :
                </label>
                <select
                  value={config.selectedSymbol}
                  onChange={(e) => applyRuleUpdate({ selectedSymbol: e.target.value }, `Actif ciblé : ${e.target.value}`)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-semibold text-white"
                >
                  {selectableSymbols.map((s) => (
                    <option key={s.symbol} value={s.symbol}>
                      [{CATEGORY_BADGE[s.category].label}] {s.displayName} ({s.symbol})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Max Simultaneous Open Positions (Hard Capped at 3) */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-[#1A2942] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-300">
                <span>Max positions simultanées :</span>
                <span className="font-mono font-bold text-teal-300">{maxOpenPositions} / 3 max</span>
              </div>
              <div className="flex items-center gap-2">
                {[1, 2, 3].map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => applyRuleUpdate({ maxOpenPositions: cap }, `Plafond : ${cap} position(s)`)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
                      maxOpenPositions === cap
                        ? 'bg-teal-500 text-slate-950'
                        : 'bg-[#0D1829] text-slate-300 hover:text-white border border-[#1A2942]'
                    }`}
                  >
                    {cap}
                  </button>
                ))}
              </div>
            </div>

            {/* Max Consecutive Losses Safety */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-[#1A2942] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-300">
                <span>Pertes consécutives max :</span>
                <span className="font-mono font-bold text-amber-300">
                  {consecutiveLosses} / {config.maxLossStreak}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {[2, 3, 4, 5].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => applyRuleUpdate({ maxLossStreak: lvl }, `Stop série : ${lvl} pertes`)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
                      config.maxLossStreak === lvl
                        ? 'bg-teal-500 text-slate-950'
                        : 'bg-[#0D1829] text-slate-300 hover:text-white border border-[#1A2942]'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            {/* Session Stop-Loss Max % and Hard Dollar Cap (Enforced in autonomousTrader.ts) */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-rose-500/25 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-300">
                  Stop-Loss Session Max :
                </label>
                <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold">
                  <span className="text-rose-300">-{config.sessionStopLossPct}%</span>
                  <span className="text-slate-400">ou max</span>
                  <span className="text-rose-400">-${config.maxSessionLossUsd || 10} USD</span>
                </div>
              </div>

              {/* Quick % buttons */}
              <div className="flex items-center gap-1">
                {[5, 8, 10, 15].map((slPct) => (
                  <button
                    key={slPct}
                    type="button"
                    onClick={() => applyRuleUpdate({ sessionStopLossPct: slPct }, `Stop session : -${slPct}%`)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
                      config.sessionStopLossPct === slPct
                        ? 'bg-rose-500 text-white shadow'
                        : 'bg-[#0D1829] text-slate-300 hover:text-white border border-[#1A2942]'
                    }`}
                  >
                    -{slPct}%
                  </button>
                ))}
              </div>

              {/* Hard Dollar USD Cap */}
              <div className="pt-1 border-t border-[#1A2942]/70 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Plafond dollar fixe (protection stricte) :</span>
                  <span className="font-mono font-bold text-rose-300">-${config.maxSessionLossUsd || 10} USD</span>
                </div>
                <div className="flex items-center gap-1">
                  {[5, 10, 15, 25].map((usd) => (
                    <button
                      key={usd}
                      type="button"
                      onClick={() => applyRuleUpdate({ maxSessionLossUsd: usd }, `Plafond perte max : -$${usd} USD`)}
                      className={`flex-1 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                        (config.maxSessionLossUsd || 10) === usd
                          ? 'bg-rose-500 text-white shadow'
                          : 'bg-[#0D1829] text-slate-300 hover:text-white border border-[#1A2942]'
                      }`}
                    >
                      -${usd}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-[10px] text-slate-400 shrink-0">USD sur-mesure ($2–$500) :</span>
                  <div className="flex items-center gap-1 ml-auto">
                    <input
                      type="number"
                      min="2"
                      max="500"
                      step="1"
                      value={customMaxLossUsdInput}
                      onChange={(e) => setCustomMaxLossUsdInput(e.target.value)}
                      onBlur={commitCustomMaxLossUsd}
                      onKeyDown={(e) => e.key === 'Enter' && commitCustomMaxLossUsd()}
                      aria-label="Plafond perte session en dollars"
                      className="w-16 px-2 py-0.5 rounded-lg bg-[#0D1829] border border-[#1A2942] focus:border-rose-400 text-xs font-mono font-bold text-white text-right outline-none"
                    />
                    <span className="text-xs font-mono text-slate-400">$</span>
                    <button
                      type="button"
                      onClick={commitCustomMaxLossUsd}
                      className="px-2 py-0.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-300 text-[10px] font-bold cursor-pointer"
                    >
                      OK
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Real Account Auto Execution Authorization Toggle */}
            <div className={`p-3 rounded-xl border space-y-2 ${
              config.realAutoAuthorized
                ? 'bg-emerald-950/20 border-emerald-500/35'
                : 'bg-[#060B16] border-[#1A2942]'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5">
                  {config.realAutoAuthorized ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>Exécution Auto Compte Réel :</span>
                </span>
                <span className={`text-[10px] font-mono font-bold ${config.realAutoAuthorized ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {config.realAutoAuthorized ? 'AUTORISÉE' : 'VERROUILLÉE'}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  applyRuleUpdate(
                    { realAutoAuthorized: !config.realAutoAuthorized },
                    !config.realAutoAuthorized ? 'Compte Réel autorisé' : 'Compte Réel verrouillé'
                  )
                }
                className={`w-full py-2 px-3 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                  config.realAutoAuthorized
                    ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                }`}
              >
                {config.realAutoAuthorized
                  ? 'Compte Réel déverrouillé (cliquer pour verrouiller)'
                  : 'Déverrouiller l’Auto-Trading en Réel (≥ $10)'}
              </button>
            </div>
          </div>
        </div>

        {/* Strategy Selector (5 cols) */}
        <div className="lg:col-span-5 rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-teal-400" />
            <span>Moteur d&apos;Analyse</span>
          </h3>

          <div className="space-y-2">
            {[
              {
                id: 'AI_CONCORDANCE',
                title: 'IA Concordance M5 + M1 + Structure + Ticks',
                desc: 'Combine tendance M5 & M1, cassures, EMA(8/21/45), RSI(14), MACD et veille politique/macro.',
                badge: 'Recommandé',
              },
              {
                id: 'BOLLINGER_REVERSAL',
                title: 'Rebond Extrême Bollinger + RSI',
                desc: 'Capture les retournements sur excès ±1.85σ avec confirmation du tick inverse.',
                badge: 'Retournement',
              },
              {
                id: 'TICK_MOMENTUM',
                title: 'Momentum Directionnel Strict',
                desc: 'Cible les impulsions franches (Ratio d’efficacité ≥ 0.34) avec MACD accélérant.',
                badge: 'Impulsion',
              },
            ].map((strat) => (
              <button
                key={strat.id}
                type="button"
                onClick={() => applyRuleUpdate({ strategy: strat.id as BotStrategyType }, `Stratégie : ${strat.badge}`)}
                className={`w-full p-3 rounded-xl text-left border transition-all cursor-pointer ${
                  config.strategy === strat.id
                    ? 'bg-teal-500/15 border-teal-500 text-white font-medium'
                    : 'bg-[#060B16] border-[#1A2942] text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="font-bold text-xs">{strat.title}</div>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-300 font-mono">
                    {strat.badge}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 mt-1 leading-snug">{strat.desc}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Active Positions & Real-Time Reversal / Cut Monitor (Closed Markets excluded from slot quota) */}
      {activePositions.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Positions Actives ({activeOpenMarketCount} / {maxOpenPositions} max · {remainingOpenSlots} places dispo)
              </span>
              {closedMarketPositionsCount > 0 && (
                <span className="px-2 py-0.5 rounded border bg-amber-500/15 border-amber-500/35 text-amber-300 text-[10px] font-mono font-bold">
                  +{closedMarketPositionsCount} marché fermé compté nul (0 place)
                </span>
              )}
            </div>
            <span className="text-[11px] font-mono text-slate-300">
              Risque SL actif cumulé max : <strong className="text-teal-300">-${totalOpenRiskUsd.toFixed(2)} USD ({totalOpenRiskPct.toFixed(2)}% du solde)</strong>
            </span>
          </div>
          {activePositions.map((pos) => (
            <div
              key={pos.contractId}
              className={`rounded-2xl bg-[#0D1829] border p-4 space-y-3 shadow-lg ${
                pos.isMarketClosed ? 'border-amber-500/45 opacity-90' : 'border-emerald-500/40'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {pos.direction === 'UP' ? (
                    <TrendingUp className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <TrendingDown className="w-5 h-5 text-rose-400" />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">
                        {pos.displayName} ({pos.contractType})
                      </span>
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${CATEGORY_BADGE[pos.category].cls}`}>
                        {CATEGORY_BADGE[pos.category].label}
                      </span>
                      {pos.isMarketClosed && (
                        <span className="px-1.5 py-0.5 rounded border bg-amber-500/20 text-amber-300 border-amber-500/40 text-[9px] font-mono font-bold">
                          MARCHÉ FERMÉ · COMPTE NUL (0)
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-slate-400">#{pos.contractId}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Mise ({config.riskPercent}%) : ${pos.stakeUsd.toFixed(2)} · SL : -${pos.stopLossUsd.toFixed(2)} · TP : +${pos.takeProfitUsd.toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right font-mono tabular-nums">
                    <div className={`text-lg font-bold ${pos.currentProfitUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {pos.currentProfitUsd >= 0 ? '+' : ''}${pos.currentProfitUsd.toFixed(2)} USD
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Pic : +${pos.peakProfitUsd.toFixed(2)}
                      {pos.management?.trailingFloorUsd != null && (
                        <> · Trailing : +${pos.management.trailingFloorUsd.toFixed(2)}</>
                      )}
                    </div>
                  </div>

                  {!pos.isMarketClosed && (
                    <button
                      type="button"
                      onClick={() => autonomousTrader.forceClosePosition(pos.contractId)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                      <span>Couper</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-[#060B16] border border-[#1A2942] text-xs text-slate-200 flex items-center justify-between gap-2">
                <span>
                  <strong>{pos.isMarketClosed ? 'Statut Fermeture :' : 'Analyse Coupure & Renversement :'}</strong>{' '}
                  {pos.management?.reason || 'Surveillance continue des bougies M1, MACD et structure…'}
                </span>
                {pos.management && !pos.isMarketClosed && (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-teal-300 shrink-0">
                    Pression inverse : {pos.management.reversalScore}%
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Real-Time Economic Calendar & Political Decisions Radar */}
      <div className={`rounded-2xl border p-4 space-y-2.5 ${
        macroPulse?.globalRiskLevel === 'CRITICAL_EVENT'
          ? 'bg-rose-950/25 border-rose-500/40'
          : macroPulse?.globalRiskLevel === 'ELEVATED_CAUTION'
          ? 'bg-amber-950/20 border-amber-500/40'
          : 'bg-[#0D1829] border-[#1A2942]'
      }`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {macroPulse?.globalRiskLevel === 'CRITICAL_EVENT' ? (
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <Globe className="w-4 h-4 text-teal-400 shrink-0" />
            )}
            <span className="text-xs font-bold uppercase tracking-wider text-white">
              Veille Économique &amp; Décisions Politiques en Temps Réel
            </span>
          </div>
          <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${
            macroPulse?.globalRiskLevel === 'CRITICAL_EVENT'
              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
              : macroPulse?.globalRiskLevel === 'ELEVATED_CAUTION'
              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
              : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
          }`}>
            {macroPulse?.globalRiskLevel === 'CRITICAL_EVENT'
              ? 'PROTECTION MACRO ACTIVE'
              : macroPulse?.globalRiskLevel === 'ELEVATED_CAUTION'
              ? 'VIGILANCE POLITIQUE / TAUX'
              : 'CLIMAT CALME'}
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-snug">
          {macroPulse
            ? macroPulse.summary
            : 'Synchronisation du calendrier économique live (NFP, CPI, Fed, BCE, BoE) et des dépêches politiques…'}
        </p>

        {macroPulse && (macroPulse.activeWindows.length > 0 || macroPulse.politicalAlerts.length > 0) && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {macroPulse.activeWindows.slice(0, 3).map((w) => (
              <span
                key={w.eventId}
                className="px-2 py-1 rounded-lg bg-[#060B16] border border-[#1A2942] text-[10px] font-mono text-slate-200"
              >
                <strong className="text-amber-300">{w.currency}</strong> · {w.title} ({w.minutesToEvent >= 0 ? `dans ${w.minutesToEvent}m` : `${w.minutesToEvent}m`})
              </span>
            ))}
            {macroPulse.politicalAlerts.slice(0, 2).map((p) => (
              <span
                key={p.id}
                className="px-2 py-1 rounded-lg bg-[#060B16] border border-[#1A2942] text-[10px] font-mono text-slate-200 truncate max-w-full"
                title={p.title}
              >
                <strong className={p.severity === 'CRITIQUE' ? 'text-rose-400' : 'text-amber-300'}>
                  {p.keywords[0]}
                </strong>{' '}
                · {p.title}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
        <div className="p-3 rounded-xl bg-[#0D1829] border border-[#1A2942]">
          <div className="text-[11px] text-slate-400">PnL Session</div>
          <div className={`text-lg font-bold ${sessionPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {sessionPnL >= 0 ? '+' : ''}${sessionPnL.toFixed(2)} USD
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#0D1829] border border-[#1A2942]">
          <div className="text-[11px] text-slate-400">Trades &amp; Taux</div>
          <div className="text-lg font-bold text-white">
            {winRate}% <span className="text-xs text-slate-400 font-sans">({winsCount}W / {lossCount}L · {tradesCount} total)</span>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#0D1829] border border-[#1A2942]">
          <div className="text-[11px] text-slate-400">Prochaine Mise ({config.riskPercent}%)</div>
          <div className="text-lg font-bold text-teal-400">${stakeCalc.stake.toFixed(2)} USD</div>
        </div>

        <div className="p-3 rounded-xl bg-[#0D1829] border border-[#1A2942]">
          <div className="text-[11px] text-slate-400">Pertes Consécutives</div>
          <div className={`text-lg font-bold ${consecutiveLosses > 0 ? 'text-amber-400' : 'text-slate-300'}`}>
            {consecutiveLosses} / {config.maxLossStreak}
          </div>
        </div>
      </div>

      {/* Multi-Period Performance & Margin % (Heure -> An) */}
      <PerformanceAnalyticsPanel compact />

      {/* Multi-Market Opportunity Radar */}
      <div className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radar className="w-4 h-4 text-teal-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Radar Multi-Marchés en Temps Réel ({watchlist.length} analysés · {categoryCounts.totalOpen} ouverts sur Deriv)
            </h3>
          </div>
          <span className="text-[11px] font-mono text-sky-300 font-semibold">
            Seuil actif : ≥ {effectiveMinConfidence}%{macroBoost > 0 ? ` (${config.minConfidence}% + ${macroBoost}% macro)` : ''} · Mise {config.riskPercent}%
          </span>
        </div>

        {/* Open Market Coverage Chips & Scope Filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL_OPEN', label: `Tous ouverts (${categoryCounts.totalOpen})` },
            { id: 'FOREX', label: `Forex (${categoryCounts.FOREX})` },
            { id: 'COMMODITIES', label: `Or & Métaux (${categoryCounts.COMMODITIES})` },
            { id: 'CRYPTO', label: `Crypto (${categoryCounts.CRYPTO})` },
            { id: 'INDICES', label: `Indices (${categoryCounts.INDICES})` },
            { id: 'SYNTHETIC', label: `Synthétiques (${categoryCounts.SYNTHETIC})` },
          ].map((scope) => (
            <button
              key={scope.id}
              type="button"
              onClick={() =>
                applyRuleUpdate(
                  {
                    scanMode: 'MULTI_ASSET',
                    marketScope: scope.id as MarketCategoryFilter,
                  },
                  `Marchés : ${scope.label}`
                )
              }
              className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                config.scanMode === 'MULTI_ASSET' && config.marketScope === scope.id
                  ? 'bg-teal-500 text-slate-950 border-teal-400'
                  : 'bg-[#060B16] text-slate-300 border-[#1A2942] hover:border-slate-600'
              }`}
            >
              {scope.label}
            </button>
          ))}
        </div>

        {watchlist.length === 0 ? (
          <div className="py-4 text-xs text-slate-400 font-mono">
            Découverte des marchés ouverts (Forex, Or, Crypto, Indices, Synthétiques) et préchargement des historiques…
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {visibleWatchlist.map((item) => {
                const ev = item.evaluation;
                const isTrade = ev.action === 'TRADE';
                const badgeCls = isTrade
                  ? ev.direction === 'UP'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : 'bg-[#0D1829] text-slate-400 border-[#1A2942]';
                const catBadge = CATEGORY_BADGE[item.category];

                return (
                  <div
                    key={item.symbol}
                    className={`p-3 rounded-xl bg-[#060B16] border space-y-1.5 ${
                      isTrade ? 'border-teal-500/50' : 'border-[#1A2942]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold shrink-0 ${catBadge.cls}`}>
                          {catBadge.label}
                        </span>
                        <span className="text-xs font-bold text-white truncate">{item.displayName}</span>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">{item.symbol}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold shrink-0 ${badgeCls}`}>
                        {isTrade ? `SIGNAL ${ev.direction} (${ev.confidence}%)` : `ATTENTE (${ev.confidence}%/${effectiveMinConfidence}%)`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-slate-400 tabular-nums">
                      <span>M5: <strong className="text-slate-200">{ev.metrics.m5Trend}</strong></span>
                      <span>M1: <strong className="text-slate-200">{ev.metrics.m1Trend}</strong></span>
                      <span>RSI: <strong className="text-slate-200">{ev.metrics.rsi14 ?? '—'}</strong></span>
                      <span>ER: <strong className="text-slate-200">{ev.metrics.efficiencyRatio?.toFixed(2) ?? '—'}</strong></span>
                      <span>Z: <strong className="text-slate-200">{ev.metrics.zScore ?? '—'}σ</strong></span>
                      <span>
                        SL/TP: <strong className="text-teal-300">-${ev.riskPlan.stopLossUsd.toFixed(2)} / +${ev.riskPlan.takeProfitUsd.toFixed(2)} ({ev.riskPlan.riskRewardRatio}:1)</strong>
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-400 leading-snug truncate" title={ev.reason}>
                      {ev.reason}
                    </div>
                  </div>
                );
              })}
            </div>

            {watchlist.length > 10 && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setShowAllRadar((v) => !v)}
                  className="px-3 py-1.5 rounded-lg bg-[#060B16] border border-[#1A2942] hover:border-teal-500/40 text-[11px] font-mono text-slate-300 cursor-pointer"
                >
                  {showAllRadar ? 'Réduire la liste' : `Voir les ${watchlist.length} marchés scannés`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Real-time Autonomous Console */}
      <div className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Journal Autonome en Direct ({logs.length})
          </h3>
          <span className="text-[10px] font-mono text-teal-400">
            Exécution continue · Tous onglets confondus
          </span>
        </div>

        {logs.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-500 font-mono">
            Initialisation des analyses en cours…
          </div>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1 font-mono text-xs">
            {logs.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#060B16] border border-[#1A2942]"
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="text-[10px] text-slate-500">
                    {new Date(log.timestamp * 1000).toLocaleTimeString()}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    log.result === 'WIN'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : log.result === 'LOSS'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : log.type === 'CONFIG'
                      ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                      : 'bg-slate-800 text-slate-300'
                  }`}>
                    {log.type}
                  </span>
                  <span className="truncate text-slate-300 text-[11px]">{log.message}</span>
                </div>

                {log.pnl !== undefined && (
                  <div className={`font-bold shrink-0 text-xs ${log.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {log.pnl >= 0 ? '+' : ''}${log.pnl.toFixed(2)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
