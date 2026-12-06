import React, {useState, useEffect} from 'react';
import {
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  History,
  Activity,
  Terminal
} from 'lucide-react';
import {
  derivClient,
  DerivAuthorizeInfo,
  DerivConnectionStatus,
  DerivContractProposal,
  DerivLogEntry,
  DerivOpenContract,
  DerivProfitTableRow,
  POPULAR_DERIV_SYMBOLS,
  DerivMarketSymbol,
  normalizeMarketLockKey
} from '../services/derivWsClient';

type DigitContractType = 'DIGITEVEN' | 'DIGITODD' | 'DIGITOVER' | 'DIGITUNDER' | 'DIGITMATCH' | 'DIGITDIFF';

export const DerivTradingTerminal: React.FC = () => {
  const [status, setStatus] = useState<DerivConnectionStatus>(derivClient.getStatus());
  const [auth, setAuth] = useState<DerivAuthorizeInfo>(derivClient.getAuthInfo());
  const [selectedSymbol, setSelectedSymbol] = useState<DerivMarketSymbol>(POPULAR_DERIV_SYMBOLS[0]);
  const [contractTypeTab, setContractTypeTab] = useState<'RISE_FALL' | 'DIGITS'>('RISE_FALL');
  const [digitType, setDigitType] = useState<DigitContractType>('DIGITEVEN');
  const [digitBarrier, setDigitBarrier] = useState<number>(5);

  const [stake, setStake] = useState<number>(5);
  const [duration, setDuration] = useState<number>(5);
  const [durationUnit, setDurationUnit] = useState<'t' | 'm' | 'h'>('t');

  const [currentSpot, setCurrentSpot] = useState<number | null>(null);
  const [recentSpots, setRecentSpots] = useState<number[]>([]);
  const [callProposal, setCallProposal] = useState<DerivContractProposal | null>(null);
  const [putProposal, setPutProposal] = useState<DerivContractProposal | null>(null);
  const [digitProposal, setDigitProposal] = useState<DerivContractProposal | null>(null);

  const [openContracts, setOpenContracts] = useState<DerivOpenContract[]>([]);
  const [openMarketKeys, setOpenMarketKeys] = useState<Set<string>>(() => derivClient.getOpenMarketKeys());
  const [liquidationBalance, setLiquidationBalance] = useState<number>(() => derivClient.getLiquidationBalance());
  const [profitTable, setProfitTable] = useState<DerivProfitTableRow[]>([]);
  const [apiLogs, setApiLogs] = useState<DerivLogEntry[]>(derivClient.getLogs().slice(0, 25));
  const [activeTab, setActiveTab] = useState<'POSITIONS' | 'HISTORIQUE' | 'LOGS'>('POSITIONS');

  const [isBuying, setIsBuying] = useState(false);
  const [orderNotification, setOrderNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [realOrderConfirmModal, setRealOrderConfirmModal] = useState<{
    proposalId: string;
    contractType: string;
    label: string;
    stake: number;
    payout: number;
    barrier?: string;
  } | null>(null);

  // Sync status, auth, balance, locks, contracts & logs
  useEffect(() => {
    const unsubStatus = derivClient.onStatusChange(setStatus);
    const unsubAuth = derivClient.onAuthChange((newAuth) => {
      if (newAuth) setAuth(newAuth);
    });
    const unsubBalance = derivClient.onBalanceChange((bal) => {
      setLiquidationBalance(Number(Math.max(0, bal).toFixed(2)));
    });
    const unsubContracts = derivClient.onOpenContractsChange(setOpenContracts);
    const unsubLocks = derivClient.onMarketLocksChange((keys) => setOpenMarketKeys(new Set(keys)));
    const unsubProfit = derivClient.onProfitTableChange(setProfitTable);
    const unsubLog = derivClient.onLog(() => {
      setApiLogs(derivClient.getLogs().slice(0, 25));
    });

    return () => {
      unsubStatus();
      unsubAuth();
      unsubBalance();
      unsubContracts();
      unsubLocks();
      unsubProfit();
      unsubLog();
    };
  }, []);

  // Auto-adapt contract mode & duration unit when switching market categories
  useEffect(() => {
    if (selectedSymbol.supportsDigits === false && contractTypeTab === 'DIGITS') {
      setContractTypeTab('RISE_FALL');
    }
    if (selectedSymbol.minDurationUnit === 'm' && durationUnit === 't') {
      setDurationUnit('m');
      if (duration > 60) setDuration(5);
    }
  }, [selectedSymbol, contractTypeTab, durationUnit, duration]);

  // Keep digit barrier within valid Deriv bounds for Over/Under
  useEffect(() => {
    if (digitType === 'DIGITOVER' && digitBarrier > 8) setDigitBarrier(8);
    if (digitType === 'DIGITUNDER' && digitBarrier < 1) setDigitBarrier(1);
  }, [digitType, digitBarrier]);

  // Subscribe to live tick for selected symbol
  useEffect(() => {
    setRecentSpots([]);
    const unsubTick = derivClient.subscribeTick(selectedSymbol.symbol, (quote) => {
      setCurrentSpot(quote);
      setRecentSpots((prev) => [...prev.slice(-15), quote]);
    });

    return () => {
      unsubTick();
    };
  }, [selectedSymbol]);

  // Request proposals for Call and Put (Rise/Fall)
  useEffect(() => {
    if (contractTypeTab !== 'RISE_FALL') return;

    const unsubCall = derivClient.requestProposal(
      {
        symbol: selectedSymbol.symbol,
        contract_type: 'CALL',
        amount: stake,
        duration,
        duration_unit: durationUnit,
      },
      setCallProposal
    );

    const unsubPut = derivClient.requestProposal(
      {
        symbol: selectedSymbol.symbol,
        contract_type: 'PUT',
        amount: stake,
        duration,
        duration_unit: durationUnit,
      },
      setPutProposal
    );

    return () => {
      unsubCall();
      unsubPut();
    };
  }, [selectedSymbol, stake, duration, durationUnit, contractTypeTab, status]);

  // Request proposal for Digits if tab is DIGITS
  useEffect(() => {
    if (contractTypeTab !== 'DIGITS') return;
    const needsBarrier = digitType === 'DIGITOVER' || digitType === 'DIGITUNDER' || digitType === 'DIGITMATCH' || digitType === 'DIGITDIFF';

    const unsubDigit = derivClient.requestProposal(
      {
        symbol: selectedSymbol.symbol,
        contract_type: digitType,
        amount: stake,
        duration,
        duration_unit: durationUnit,
        barrier: needsBarrier ? String(digitBarrier) : undefined,
      },
      setDigitProposal
    );

    return () => {
      unsubDigit();
    };
  }, [selectedSymbol, stake, duration, durationUnit, contractTypeTab, digitType, digitBarrier, status]);

  const handleExecuteTrade = async (
    proposal: DerivContractProposal,
    contractType: string,
    label: string,
    barrier?: string
  ) => {
    const activeLock = derivClient.hasActivePositionOnMarket(selectedSymbol.symbol);
    if (activeLock.locked) {
      setOrderNotification({
        type: 'error',
        message: `Position personnelle déjà ouverte sur ${activeLock.marketKey}. Clôturez votre position en cours avant d'ouvrir un nouveau trade sur ce marché.`,
      });
      return;
    }

    const liveLiq = derivClient.getLiquidationBalance();
    if (stake < 0.35 || stake > liveLiq || proposal.ask_price > liveLiq) {
      setOrderNotification({
        type: 'error',
        message: `Mise ($${Math.max(stake, proposal.ask_price).toFixed(2)}) supérieure à votre solde en liquidation ($${liveLiq.toFixed(2)} ${derivClient.getCurrency()}).`,
      });
      return;
    }

    if (derivClient.isRealAccount()) {
      setRealOrderConfirmModal({
        proposalId: proposal.id,
        contractType,
        label,
        stake: proposal.ask_price,
        payout: proposal.payout,
        barrier,
      });
      return;
    }

    await performDirectBuy(proposal, contractType, label, barrier);
  };

  const performDirectBuy = async (
    proposal: DerivContractProposal,
    contractType: string,
    label: string,
    barrier?: string
  ) => {
    setIsBuying(true);
    setOrderNotification(null);
    try {
      const res = await derivClient.buyContract(proposal.id, proposal.ask_price, {
        symbol: selectedSymbol.symbol,
        contract_type: contractType,
        duration,
        duration_unit: durationUnit,
        payout: proposal.payout,
        barrier,
      });

      if (res.ok) {
        setOrderNotification({
          type: 'success',
          message: `Ordre ${label} #${res.contractId ?? ''} (${derivClient.isRealAccount() ? 'Réel' : 'Démo'}) exécuté sur ${selectedSymbol.displayName} !`,
        });
      } else {
        setOrderNotification({
          type: 'error',
          message: res.error || "Échec de l'envoi de l'ordre. Vérifiez votre solde et votre jeton Deriv.",
        });
      }
    } finally {
      setIsBuying(false);
      setRealOrderConfirmModal(null);
    }
  };

  const handleSellEarly = async (contractId: number) => {
    await derivClient.sellContract(contractId, 0);
  };

  const isReal = derivClient.isRealAccount();
  const isLiveSynced = derivClient.isLiveSyncedWithDeriv();
  const priceDecimals = selectedSymbol.symbol.includes('frx') && !selectedSymbol.symbol.includes('XAU') ? 4 : 2;
  const lastDigit = currentSpot != null ? Math.abs(Math.round(currentSpot * Math.pow(10, priceDecimals))) % 10 : null;
  const activeOpenList = openContracts.filter((c) => c.is_sold === 0 && c.is_expired === 0);
  const slicedSpots = recentSpots.slice(-6);
  const needsBarrier = digitType === 'DIGITOVER' || digitType === 'DIGITUNDER' || digitType === 'DIGITMATCH' || digitType === 'DIGITDIFF';
  const selectedMarketKey = normalizeMarketLockKey(selectedSymbol.symbol);
  const isSelectedMarketLocked = openMarketKeys.has(selectedMarketKey);
  const isStakeOverBalance = stake > liquidationBalance;
  const isStakeInvalid = !Number.isFinite(stake) || stake < 0.35 || isStakeOverBalance;

  return (
    <div className="space-y-4">
      {/* Real Order Safety Confirmation Modal */}
      {realOrderConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-[#0D1829] border border-emerald-500/50 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-emerald-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-white">Confirmation d&apos;Ordre en COMPTE RÉEL</h3>
            </div>
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 space-y-2">
              <p className="font-semibold">
                Attention : Cet ordre sera exécuté avec votre capital réel sur Deriv ({auth.loginid}).
              </p>
              <div className="font-mono space-y-1 text-slate-200">
                <div>Actif : <span className="font-bold text-white">{selectedSymbol.displayName}</span></div>
                <div>
                  Contrat : <span className="font-bold text-white">{realOrderConfirmModal.label}</span>
                  {realOrderConfirmModal.barrier !== undefined ? ` (Seuil ${realOrderConfirmModal.barrier})` : ''}
                </div>
                <div>Mise : <span className="font-bold text-white">${realOrderConfirmModal.stake.toFixed(2)} {derivClient.getCurrency()}</span></div>
                <div>Gain potentiel : <span className="font-bold text-emerald-400">+${(realOrderConfirmModal.payout - realOrderConfirmModal.stake).toFixed(2)} {derivClient.getCurrency()}</span></div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRealOrderConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-[#14233D] text-slate-300 hover:text-white text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isBuying}
                onClick={() =>
                  performDirectBuy(
                    {
                      id: realOrderConfirmModal.proposalId,
                      ask_price: realOrderConfirmModal.stake,
                      payout: realOrderConfirmModal.payout,
                      spot: currentSpot || 1000,
                      spot_time: Math.floor(Date.now() / 1000),
                      longcode: '',
                      display_value: '',
                    },
                    realOrderConfirmModal.contractType,
                    realOrderConfirmModal.label,
                    realOrderConfirmModal.barrier
                  )
                }
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold shadow-lg"
              >
                {isBuying ? 'Exécution…' : 'Confirmer le Trade Réel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header Notification Banner */}
      {orderNotification && (
        <div
          className={`flex items-center justify-between p-3 rounded-xl border text-xs font-medium ${
            orderNotification.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {orderNotification.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{orderNotification.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setOrderNotification(null)}
            className="text-slate-400 hover:text-white ml-2"
          >
            ×
          </button>
        </div>
      )}

      {/* Deriv Sync Context Callout */}
      {!isLiveSynced ? (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
            <span>
              {isReal ? (
                <>
                  <strong>Mode Réel en attente d&apos;autorisation :</strong>{' '}
                  {status === 'ERROR'
                    ? 'Le jeton Deriv a été rejeté. Vérifiez votre jeton et App ID dans Paramètres.'
                    : auth.is_virtual === 1
                    ? 'Votre jeton actuel est un jeton Démo. Configurez un jeton Réel dans Paramètres.'
                    : 'Connexion aux serveurs Deriv en cours…'}
                </>
              ) : (
                <>
                  <strong>Simulateur Démo Local ($10,000 USD) :</strong> Vos ordres Démo s&apos;exécutent en sécurité dans l&apos;application sans toucher votre solde réel Deriv. Basculez sur <em>Real</em> ou liez un jeton VRTC pour trader en direct sur Deriv.
                </>
              )}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 font-medium">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
          <span>
            <strong>Synchronisé avec Deriv ({auth.loginid}) :</strong> Vos ordres sont transmis en direct sur les serveurs Deriv et visibles dans votre application Deriv.
          </span>
        </div>
      )}

      {/* Main Trading Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Asset Selector & Live Spot Monitor (4 cols) */}
        <div className="lg:col-span-4 rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Marchés Deriv</h3>
            <span className="text-[10px] font-mono text-teal-400">
              {status === 'AUTHORIZED' || status === 'CONNECTED' ? 'Flux officiel en direct' : 'Flux de secours'}
            </span>
          </div>

          {/* Asset List */}
          <div className="space-y-1 max-h-60 overflow-y-auto pr-1">
            {POPULAR_DERIV_SYMBOLS.map((sym) => {
              const isSelected = selectedSymbol.symbol === sym.symbol;
              const symLocked = openMarketKeys.has(normalizeMarketLockKey(sym.symbol));
              return (
                <button
                  key={sym.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(sym)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-teal-500/20 border border-teal-500/50 text-white font-semibold'
                      : 'hover:bg-[#14233D] text-slate-300 border border-transparent'
                  }`}
                >
                  <div className="truncate">
                    <div className="truncate text-xs flex items-center gap-1.5">
                      <span>{sym.displayName}</span>
                      {symLocked && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-500/40 text-[9px] font-bold text-purple-300">
                          🔒 En cours
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400">{sym.category}</div>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 ml-2 shrink-0">{sym.symbol}</span>
                </button>
              );
            })}
          </div>

          {/* Current Spot Price Display Card */}
          <div className="p-4 rounded-xl bg-[#060B16] border border-[#1A2942] space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Spot {selectedSymbol.displayName}</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            </div>

            <div className="flex items-baseline justify-between font-mono">
              <div className="text-2xl font-bold tracking-tight text-white tabular-nums">
                {currentSpot !== null ? currentSpot.toFixed(priceDecimals) : 'Chargement…'}
              </div>
              {lastDigit !== null && (
                <div className="px-2 py-0.5 rounded bg-teal-500/15 border border-teal-500/30 text-teal-300 text-xs font-bold">
                  Dernier chiffre : {lastDigit}
                </div>
              )}
            </div>

            {/* Sparkline / Recent Ticks bar */}
            {slicedSpots.length > 1 && (
              <div className="pt-2 border-t border-[#1A2942] flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>Derniers ticks :</span>
                <div className="flex items-center gap-1 flex-wrap justify-end">
                  {slicedSpots.map((sp, idx) => (
                    <span
                      key={idx}
                      className={`px-1 rounded ${
                        idx > 0 && sp >= slicedSpots[idx - 1]
                          ? 'text-emerald-400 bg-emerald-500/10'
                          : 'text-rose-400 bg-rose-500/10'
                      }`}
                    >
                      {sp.toFixed(priceDecimals)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Order Configuration & Execution Deck (8 cols) */}
        <div className="lg:col-span-8 rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-4">
          {/* Contract Type Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1A2942] pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setContractTypeTab('RISE_FALL')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  contractTypeTab === 'RISE_FALL'
                    ? 'bg-teal-500 text-slate-950'
                    : 'bg-[#14233D] text-slate-300 hover:text-white'
                }`}
              >
                Hausse / Baisse (Rise &amp; Fall)
              </button>
              <button
                type="button"
                disabled={selectedSymbol.supportsDigits === false}
                onClick={() => setContractTypeTab('DIGITS')}
                title={selectedSymbol.supportsDigits === false ? 'Disponible uniquement sur les Indices Synthétiques Volatility' : undefined}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  contractTypeTab === 'DIGITS'
                    ? 'bg-teal-500 text-slate-950'
                    : 'bg-[#14233D] text-slate-300 hover:text-white'
                }`}
              >
                Chiffres (Digits)
              </button>
            </div>

            <div className="text-right text-[11px] font-mono">
              <span className="text-slate-400">Mode : </span>
              <span className={`font-bold ${isReal ? 'text-emerald-400' : 'text-teal-400'}`}>
                {isReal ? 'RÉEL' : 'DÉMO'}
              </span>
            </div>
          </div>

          {/* Trade Parameters: Stake & Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Stake Input */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-[#1A2942] space-y-2">
              <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span>Mise (Stake en {derivClient.getCurrency()})</span>
                <span className="text-[10px] text-teal-400 font-normal">
                  Min: $0.35 · Max solde: ${liquidationBalance.toFixed(2)}
                </span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0.35"
                  max={Math.max(0.35, liquidationBalance)}
                  step="any"
                  value={stake}
                  onChange={(e) => setStake(Math.max(0.35, Number(e.target.value) || 0.35))}
                  className={`w-full px-3 py-2 rounded-lg bg-[#0D1829] border text-sm font-mono font-bold focus:outline-none ${
                    isStakeOverBalance
                      ? 'border-rose-500 text-rose-300 focus:border-rose-400'
                      : 'border-[#1A2942] text-white focus:border-teal-500'
                  }`}
                />
                <div className="flex items-center gap-1">
                  {[
                    { label: '10%', val: Number(Math.max(0.35, liquidationBalance * 0.1).toFixed(2)) },
                    { label: '25%', val: Number(Math.max(0.35, liquidationBalance * 0.25).toFixed(2)) },
                    { label: 'MAX', val: liquidationBalance },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={liquidationBalance < 0.35}
                      onClick={() => setStake(Math.min(liquidationBalance, Math.max(0.35, preset.val)))}
                      className="px-2 py-1.5 rounded bg-[#14233D] text-[11px] font-mono text-slate-300 hover:text-white hover:bg-teal-500/20 disabled:opacity-40"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              {isStakeOverBalance && (
                <div className="text-[10px] text-rose-400 font-semibold">
                  Montant supérieur à votre solde en liquidation (${liquidationBalance.toFixed(2)}).
                </div>
              )}
            </div>

            {/* Duration Input */}
            <div className="p-3 rounded-xl bg-[#060B16] border border-[#1A2942] space-y-2">
              <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span>Durée du contrat</span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {selectedSymbol.minDurationUnit === 'm' ? 'Min: 15 min (Forex/Crypto)' : 'Ticks / Min / H'}
                </span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max={durationUnit === 't' ? 10 : 3600}
                  value={duration}
                  onChange={(e) => {
                    const max = durationUnit === 't' ? 10 : 3600;
                    setDuration(Math.min(max, Math.max(1, Number(e.target.value) || 1)));
                  }}
                  className="w-24 px-3 py-2 rounded-lg bg-[#0D1829] border border-[#1A2942] text-sm font-mono font-bold text-white focus:outline-none focus:border-teal-500"
                />
                <div className="flex items-center gap-1">
                  {[
                    { unit: 't', label: 'Ticks', disabled: selectedSymbol.minDurationUnit === 'm' },
                    { unit: 'm', label: 'Minutes', disabled: false },
                    { unit: 'h', label: 'Heures', disabled: false },
                  ].map((u) => (
                    <button
                      key={u.unit}
                      type="button"
                      disabled={u.disabled}
                      onClick={() => {
                        setDurationUnit(u.unit as 't' | 'm' | 'h');
                        if (u.unit === 't' && duration > 10) setDuration(5);
                      }}
                      className={`px-2.5 py-1.5 rounded text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        durationUnit === u.unit
                          ? 'bg-teal-500 text-slate-950'
                          : 'bg-[#14233D] text-slate-300 hover:text-white'
                      }`}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {isSelectedMarketLocked && (
            <div className="p-3 rounded-xl bg-purple-950/70 border border-purple-500/50 text-xs text-purple-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-purple-300 shrink-0" />
              <span>
                <strong>Marché verrouillé ({selectedSymbol.displayName}) :</strong> vous avez déjà une position personnelle ouverte sur ce marché. Fermez-la dans « Positions Ouvertes » ci-dessous avant d&apos;ouvrir un second trade.
              </span>
            </div>
          )}

          {/* Rise / Fall Execution Buttons */}
          {contractTypeTab === 'RISE_FALL' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {/* CALL / HAUSSE BUTTON */}
              <button
                type="button"
                disabled={isBuying || !callProposal || isSelectedMarketLocked || isStakeInvalid}
                onClick={() => callProposal && handleExecuteTrade(callProposal, 'CALL', 'HAUSSE (CALL)')}
                className="group relative flex flex-col p-4 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-600/10 border-2 border-emerald-500/50 hover:border-emerald-400 hover:from-emerald-500/30 transition-all text-left space-y-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-base">
                    <TrendingUp className="w-5 h-5" />
                    <span>HAUSSE (CALL)</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                    {duration} {durationUnit === 't' ? 'ticks' : durationUnit === 'm' ? 'min' : 'h'}
                  </span>
                </div>

                <div className="text-xs text-slate-300">
                  Gagne si le cours clôture plus haut que le spot d&apos;entrée.
                </div>

                <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between font-mono text-xs">
                  <div>
                    <span className="text-slate-400 text-[11px]">Mise : </span>
                    <span className="font-bold text-white">${callProposal?.ask_price.toFixed(2) ?? stake.toFixed(2)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-400 text-[11px]">Gain : </span>
                    <span className="font-bold text-emerald-400 text-sm">
                      {callProposal ? `+$${(callProposal.payout - callProposal.ask_price).toFixed(2)}` : 'Calcul…'}
                    </span>
                    {callProposal && callProposal.ask_price > 0 && (
                      <span className="text-[10px] text-emerald-300 ml-1">
                        (+{(((callProposal.payout - callProposal.ask_price) / callProposal.ask_price) * 100).toFixed(0)}%)
                      </span>
                    )}
                  </div>
                </div>
              </button>

              {/* PUT / BAISSE BUTTON */}
              <button
                type="button"
                disabled={isBuying || !putProposal || isSelectedMarketLocked || isStakeInvalid}
                onClick={() => putProposal && handleExecuteTrade(putProposal, 'PUT', 'BAISSE (PUT)')}
                className="group relative flex flex-col p-4 rounded-2xl bg-gradient-to-br from-rose-500/20 to-rose-600/10 border-2 border-rose-500/50 hover:border-rose-400 hover:from-rose-500/30 transition-all text-left space-y-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-rose-400 font-bold text-base">
                    <TrendingDown className="w-5 h-5" />
                    <span>BAISSE (PUT)</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">
                    {duration} {durationUnit === 't' ? 'ticks' : durationUnit === 'm' ? 'min' : 'h'}
                  </span>
                </div>

                <div className="text-xs text-slate-300">
                  Gagne si le cours clôture plus bas que le spot d&apos;entrée.
                </div>

                <div className="pt-2 border-t border-rose-500/20 flex items-center justify-between font-mono text-xs">
                  <div>
                    <span className="text-slate-400 text-[11px]">Mise : </span>
                    <span className="font-bold text-white">${putProposal?.ask_price.toFixed(2) ?? stake.toFixed(2)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-400 text-[11px]">Gain : </span>
                    <span className="font-bold text-rose-400 text-sm">
                      {putProposal ? `+$${(putProposal.payout - putProposal.ask_price).toFixed(2)}` : 'Calcul…'}
                    </span>
                    {putProposal && putProposal.ask_price > 0 && (
                      <span className="text-[10px] text-rose-300 ml-1">
                        (+{(((putProposal.payout - putProposal.ask_price) / putProposal.ask_price) * 100).toFixed(0)}%)
                      </span>
                    )}
                  </div>
                </div>
              </button>
            </div>
          )}

          {/* Digits Execution Deck */}
          {contractTypeTab === 'DIGITS' && (
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'DIGITEVEN', label: 'Chiffre Pair (Even)' },
                    { id: 'DIGITODD', label: 'Chiffre Impair (Odd)' },
                    { id: 'DIGITOVER', label: 'Supérieur à (Over)' },
                    { id: 'DIGITUNDER', label: 'Inférieur à (Under)' },
                    { id: 'DIGITMATCH', label: 'Correspond à (Matches)' },
                    { id: 'DIGITDIFF', label: 'Diffère de (Differs)' },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDigitType(d.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      digitType === d.id
                        ? 'bg-teal-500 text-slate-950 font-bold'
                        : 'bg-[#14233D] text-slate-300 hover:text-white'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              {needsBarrier && (
                <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-[#060B16] border border-[#1A2942]">
                  <span className="text-xs text-slate-300">Chiffre cible (0-9) :</span>
                  <div className="flex items-center gap-1 flex-wrap">
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
                      const disabledDigit =
                        (digitType === 'DIGITOVER' && n === 9) ||
                        (digitType === 'DIGITUNDER' && n === 0);
                      return (
                        <button
                          key={n}
                          type="button"
                          disabled={disabledDigit}
                          onClick={() => setDigitBarrier(n)}
                          className={`w-7 h-7 rounded-lg text-xs font-mono font-bold transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                            digitBarrier === n
                              ? 'bg-teal-500 text-slate-950'
                              : 'bg-[#14233D] text-slate-300 hover:text-white'
                          }`}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={isBuying || !digitProposal || isSelectedMarketLocked || isStakeInvalid}
                onClick={() =>
                  digitProposal &&
                  handleExecuteTrade(
                    digitProposal,
                    digitType,
                    `${digitType}${needsBarrier ? ` (${digitBarrier})` : ''}`,
                    needsBarrier ? String(digitBarrier) : undefined
                  )
                }
                className="w-full p-4 rounded-2xl bg-gradient-to-r from-teal-500/20 to-sky-500/20 border-2 border-teal-500/50 hover:border-teal-400 text-left space-y-2 disabled:opacity-50"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white text-base">
                    ACHETER CONTRAT DIGIT : {digitType} {needsBarrier ? `(${digitBarrier})` : ''}
                  </span>
                  <span className="font-mono text-sm text-teal-400 font-bold">
                    Gain : {digitProposal ? `+$${(digitProposal.payout - digitProposal.ask_price).toFixed(2)}` : 'Calcul…'}
                  </span>
                </div>
                <div className="text-xs text-slate-300 flex items-center justify-between">
                  <span>
                    Dernier chiffre observé : <span className="font-mono font-bold text-teal-300">{lastDigit ?? '—'}</span>
                  </span>
                  <span className="font-mono text-slate-400">
                    Mise : ${digitProposal?.ask_price.toFixed(2) ?? stake.toFixed(2)} · Payout : ${digitProposal?.payout.toFixed(2) ?? '—'}
                  </span>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Open Positions, Deriv Profit Table & Live API Logs */}
      <div className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1A2942] pb-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('POSITIONS')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeTab === 'POSITIONS'
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Activity className="w-4 h-4" />
              <span>Positions Ouvertes ({activeOpenList.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('HISTORIQUE')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeTab === 'HISTORIQUE'
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <History className="w-4 h-4" />
              <span>Historique Deriv ({profitTable.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('LOGS')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeTab === 'LOGS'
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Terminal className="w-4 h-4" />
              <span>Journal API ({apiLogs.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => derivClient.fetchProfitTable()}
            className="text-xs text-slate-400 hover:text-teal-400 font-medium"
          >
            Actualiser
          </button>
        </div>

        {/* Tab 1: Live Open Contracts */}
        {activeTab === 'POSITIONS' && (
          <div>
            {activeOpenList.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500">
                Aucune position ouverte actuellement sur Deriv. Sélectionnez un actif et exécutez un ordre ci-dessus.
              </div>
            ) : (
              <div className="space-y-2">
                {activeOpenList.map((c) => {
                  const isProfit = c.profit >= 0;
                  return (
                    <div
                      key={c.contract_id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#060B16] border border-[#1A2942] text-xs font-mono tabular-nums"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white text-sm">
                            {c.symbol} · {c.contract_type}
                          </span>
                          <span className="text-[10px] text-slate-500">#{c.contract_id}</span>
                          <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold">
                            EN COURS {typeof c.ticks_remaining === 'number' ? `(${c.ticks_remaining}t)` : ''}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-sans">
                          Spot d&apos;entrée : {c.entry_spot ?? '—'} · Spot actuel : {c.current_spot ?? '—'}
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className="text-[11px] text-slate-400">Mise : ${c.buy_price.toFixed(2)}</div>
                          <div className={`font-bold text-sm ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {isProfit ? '+' : ''}${c.profit.toFixed(2)} USD
                          </div>
                        </div>

                        {c.is_sold === 0 && (
                          <button
                            type="button"
                            onClick={() => handleSellEarly(c.contract_id)}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 hover:bg-rose-500/30 text-xs font-semibold"
                          >
                            Vendre
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Profit Table / Transaction History */}
        {activeTab === 'HISTORIQUE' && (
          <div>
            {profitTable.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500">
                Aucun historique récent renvoyé par Deriv pour ce compte.
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {profitTable.map((row) => {
                  const won = row.profit > 0;
                  return (
                    <div
                      key={row.transaction_id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#060B16] border border-[#1A2942] text-xs font-mono tabular-nums"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            won ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}>
                            {won ? 'GAGNÉ' : 'PERDU'}
                          </span>
                          <span className="font-bold text-white text-xs">Contrat #{row.contract_id}</span>
                          <span className="text-[10px] text-slate-500">
                            {new Date(row.purchase_time * 1000).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate max-w-md font-sans">
                          {row.shortcode || row.longcode}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-[11px] text-slate-400">
                          Achat : ${row.buy_price.toFixed(2)} · Vente : ${row.sell_price.toFixed(2)}
                        </div>
                        <div className={`font-bold text-sm ${won ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {won ? '+' : ''}${row.profit.toFixed(2)} USD
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Live Deriv API & Execution Logs */}
        {activeTab === 'LOGS' && (
          <div>
            {apiLogs.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500 font-mono">
                Aucun événement Deriv enregistré pour le moment.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1 font-mono text-xs">
                {apiLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start gap-2 p-2.5 rounded-lg bg-[#060B16] border border-[#1A2942]"
                  >
                    <span className="text-[10px] text-slate-500 shrink-0">
                      {new Date(log.ts * 1000).toLocaleTimeString()}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                        log.level === 'error'
                          ? 'bg-rose-500/20 text-rose-300'
                          : log.level === 'warn'
                          ? 'bg-amber-500/20 text-amber-300'
                          : log.level === 'trade'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {log.level}
                    </span>
                    <span className="text-slate-300 text-[11px] leading-relaxed">{log.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
