import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  StopCircle,
  Trash2,
  TrendingDown,
  TrendingUp,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AIPositionEvaluation,
  AssetSymbol,
  AutoTradeRecord,
  CandidatePositionInput,
  OpenPositionRef,
  Timeframe,
  TradeLesson,
} from '../../shared/types';
import {autonomousTrader} from '../services/autonomousTrader';
import {
  derivClient,
  DerivAuthorizeInfo,
  DerivConnectionStatus,
  DerivDiscoveredSymbol,
  DerivOpenContract,
} from '../services/derivWsClient';
import {formatUtcTime, getAssetDecimals} from '../utils/formatters';
import {buildMarketCatalog, CATEGORY_LABELS_FR, normalizeToDerivSymbol} from '../utils/marketCatalog';

interface AutoTraderPanelProps {
  activeSymbol?: AssetSymbol;
  activeTimeframe?: Timeframe;
  latestObservedPrice?: number | null;
  onOpenDerivSettings?: () => void;
}

interface TradableAssetOption {
  symbol: string;
  derivSymbol: string;
  label: string;
  category: string;
  defaultDurationUnit: 't' | 'm';
  defaultDuration: number;
  decimals: number;
}

const TRADABLE_ASSETS: TradableAssetOption[] = [
  {symbol: 'BTCUSD', derivSymbol: 'cryBTCUSD', label: 'BTC/USD (Bitcoin)', category: 'CRYPTO', defaultDurationUnit: 'm', defaultDuration: 15, decimals: 2},
  {symbol: 'XAUUSD', derivSymbol: 'frxXAUUSD', label: 'XAU/USD (Or)', category: 'MÉTAUX', defaultDurationUnit: 'm', defaultDuration: 15, decimals: 2},
  {symbol: 'EURUSD', derivSymbol: 'frxEURUSD', label: 'EUR/USD', category: 'FOREX', defaultDurationUnit: 'm', defaultDuration: 15, decimals: 5},
  {symbol: 'frxGBPUSD', derivSymbol: 'frxGBPUSD', label: 'GBP/USD', category: 'FOREX', defaultDurationUnit: 'm', defaultDuration: 15, decimals: 5},
  {symbol: 'frxUSDJPY', derivSymbol: 'frxUSDJPY', label: 'USD/JPY', category: 'FOREX', defaultDurationUnit: 'm', defaultDuration: 15, decimals: 3},
  {symbol: 'cryETHUSD', derivSymbol: 'cryETHUSD', label: 'ETH/USD (Ethereum)', category: 'CRYPTO', defaultDurationUnit: 'm', defaultDuration: 15, decimals: 2},
  {symbol: 'R_100', derivSymbol: 'R_100', label: 'Volatility 100 Index', category: 'SYNTH', defaultDurationUnit: 't', defaultDuration: 5, decimals: 2},
  {symbol: '1HZ100V', derivSymbol: '1HZ100V', label: 'Volatility 100 (1s)', category: 'SYNTH', defaultDurationUnit: 't', defaultDuration: 5, decimals: 2},
  {symbol: 'R_75', derivSymbol: 'R_75', label: 'Volatility 75 Index', category: 'SYNTH', defaultDurationUnit: 't', defaultDuration: 5, decimals: 2},
];

const TIMEFRAME_OPTIONS: Timeframe[] = ['M1', 'M5', 'M15', 'M45', 'H1', 'H4', 'D1'];

function formatDynamicPrice(symbol: string, value: number): string {
  const asset = TRADABLE_ASSETS.find((a) => a.symbol === symbol || a.derivSymbol === symbol);
  const dec = asset?.decimals ?? getAssetDecimals(symbol, value);
  return value.toFixed(dec);
}

function getDerivSymbol(symbol: string): string {
  const found = TRADABLE_ASSETS.find((a) => a.symbol === symbol || a.derivSymbol === symbol);
  return found ? found.derivSymbol : normalizeToDerivSymbol(symbol);
}

function isCoreQuantSymbol(symbol: string): boolean {
  return symbol === 'BTCUSD' || symbol === 'XAUUSD' || symbol === 'EURUSD';
}

export const AutoTraderPanel: React.FC<AutoTraderPanelProps> = ({
  activeSymbol = 'BTCUSD',
  activeTimeframe = 'M15',
  latestObservedPrice = null,
  onOpenDerivSettings,
}) => {
  // Deriv account & sync state (Demo or Real)
  const [accountMode, setAccountMode] = useState<'DEMO' | 'REAL'>(derivClient.getAccountMode());
  const [derivBalance, setDerivBalance] = useState<number>(derivClient.getBalance());
  const [derivCurrency, setDerivCurrency] = useState<string>(derivClient.getCurrency());
  const [derivAuth, setDerivAuth] = useState<DerivAuthorizeInfo>(derivClient.getAuthInfo());
  const [derivStatus, setDerivStatus] = useState<DerivConnectionStatus>(derivClient.getStatus());

  // Background Auto-Scanner state
  const [autoScannerEnabled, setAutoScannerEnabled] = useState(false);
  const [scannerDemoBalance, setScannerDemoBalance] = useState(1000.0);
  const [scannerOpenCount, setScannerOpenCount] = useState(0);
  const [toggleLoading, setToggleLoading] = useState(false);

  // Bot Risk Rules sync (reflects % configured in Règles d'Exécution & Gestion du Risque)
  const [botRiskPercent, setBotRiskPercent] = useState<number>(() => autonomousTrader.getState().config.riskPercent);
  const [botMinConfidence, setBotMinConfidence] = useState<number>(() => autonomousTrader.getState().config.minConfidence);
  const [stakeManuallyEdited, setStakeManuallyEdited] = useState<boolean>(false);

  // Candidate position builder form
  const [formSymbol, setFormSymbol] = useState<string>(activeSymbol);
  const [formDirection, setFormDirection] = useState<'BUY' | 'SELL'>('BUY');
  const [formTimeframe, setFormTimeframe] = useState<Timeframe>(activeTimeframe);
  const [formStake, setFormStake] = useState<number>(() => {
    const st = autonomousTrader.getState();
    const minS = st.config.executionMode === 'MULTIPLIER_SL_TP' ? 1 : 0.35;
    return Number(Math.max(minS, (derivClient.getBalance() * st.config.riskPercent) / 100).toFixed(2));
  });
  const [formExecutionMode, setFormExecutionMode] = useState<'MULTIPLIER_SL_TP' | 'RISE_FALL_OPTIONS'>(
    () => autonomousTrader.getState().config.executionMode
  );
  const [formMultiplier, setFormMultiplier] = useState<number>(100);
  const [showOptionalLevels, setShowOptionalLevels] = useState(false);
  const [formDesiredEntry, setFormDesiredEntry] = useState<string>('');
  const [formDesiredSL, setFormDesiredSL] = useState<string>('');
  const [formDesiredTP, setFormDesiredTP] = useState<string>('');
  const [formNote, setFormNote] = useState<string>('');

  // Queued candidate positions ("tous les positions possibles")
  const [candidates, setCandidates] = useState<CandidatePositionInput[]>([]);

  // AI Analysis & Execution state
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [latestEvaluations, setLatestEvaluations] = useState<AIPositionEvaluation[]>([]);

  // Persistent Journal, Evaluation History & Loss Lessons
  const [trades, setTrades] = useState<AutoTradeRecord[]>([]);
  const [evalHistory, setEvalHistory] = useState<AIPositionEvaluation[]>([]);
  const [lossLessons, setLossLessons] = useState<TradeLesson[]>([]);
  const [journalTab, setJournalTab] = useState<'TRADES' | 'ANALYSES' | 'LESSONS'>('TRADES');

  // Live Deriv open contracts & manual closing state
  const [liveOpenContracts, setLiveOpenContracts] = useState<DerivOpenContract[]>(() =>
    derivClient.getOpenContracts().filter((c) => c.is_sold === 0 && c.is_expired === 0)
  );
  const [closingTradeId, setClosingTradeId] = useState<string | null>(null);
  const [closingContractId, setClosingContractId] = useState<number | null>(null);

  const [discoveredSymbols, setDiscoveredSymbols] = useState<DerivDiscoveredSymbol[]>(() =>
    derivClient.getCachedDiscoveredSymbols()
  );

  // Sync active chart symbol/timeframe when user has not manually customized form yet
  useEffect(() => {
    setFormSymbol(activeSymbol);
  }, [activeSymbol]);

  useEffect(() => {
    if (TIMEFRAME_OPTIONS.includes(activeTimeframe)) {
      setFormTimeframe(activeTimeframe);
    }
  }, [activeTimeframe]);

  // Sync with DerivWsClient (Demo / Real) + open contracts
  useEffect(() => {
    const unsubStatus = derivClient.onStatusChange((st) => {
      setDerivStatus(st);
      if (st === 'CONNECTED' || st === 'AUTHORIZED') {
        derivClient.fetchActiveSymbols().then(setDiscoveredSymbols).catch(() => undefined);
      }
    });
    const unsubAuth = derivClient.onAuthChange((newAuth) => {
      if (newAuth) setDerivAuth(newAuth);
      setAccountMode(derivClient.getAccountMode());
      setDerivBalance(derivClient.getBalance());
      setDerivCurrency(derivClient.getCurrency());
    });
    const unsubBal = derivClient.onBalanceChange((bal, curr) => {
      setDerivBalance(bal);
      if (curr) setDerivCurrency(curr);
      setAccountMode(derivClient.getAccountMode());
    });
    const unsubContracts = derivClient.onOpenContractsChange((contracts) => {
      setLiveOpenContracts(contracts.filter((c) => c.is_sold === 0 && c.is_expired === 0));
    });
    const unsubAuto = autonomousTrader.subscribe((state) => {
      setBotRiskPercent(state.config.riskPercent);
      setBotMinConfidence(state.config.minConfidence);
      setFormExecutionMode(state.config.executionMode);
      if (state.discoveredSymbols.length > 0) {
        setDiscoveredSymbols(state.discoveredSymbols);
      }
      if (!stakeManuallyEdited) {
        const minS = state.config.executionMode === 'MULTIPLIER_SL_TP' ? 1 : 0.35;
        const computed = Number(Math.max(minS, (derivClient.getBalance() * state.config.riskPercent) / 100).toFixed(2));
        setFormStake(computed);
      }
    });
    return () => {
      unsubStatus();
      unsubAuth();
      unsubBal();
      unsubContracts();
      unsubAuto();
    };
  }, [stakeManuallyEdited]);

  useEffect(() => {
    if (!stakeManuallyEdited) {
      const minS = formExecutionMode === 'MULTIPLIER_SL_TP' ? 1 : 0.35;
      const computed = Number(Math.max(minS, (derivBalance * botRiskPercent) / 100).toFixed(2));
      setFormStake(computed);
    }
  }, [derivBalance, botRiskPercent, formExecutionMode, stakeManuallyEdited]);

  const reconcileSettledContracts = useCallback(async (loadedTrades: AutoTradeRecord[]) => {
    const openContractTrades = loadedTrades.filter((t) => t.status === 'OPEN' && t.contractId != null);
    if (openContractTrades.length === 0) return false;

    const allContracts = derivClient.getOpenContracts();
    const profitTable = derivClient.getProfitTable();
    let anyReconciled = false;

    for (const t of openContractTrades) {
      const cId = t.contractId!;
      const oc = allContracts.find((c) => c.contract_id === cId);
      const pt = profitTable.find((p) => p.contract_id === cId);

      if (oc && (oc.is_sold === 1 || oc.is_expired === 1)) {
        const finalStatus: AutoTradeRecord['status'] = oc.profit >= 0 ? 'CLOSED_TP' : 'CLOSED_SL';
        await fetch('/api/auto-trade/settle', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            tradeId: t.id,
            contractId: cId,
            status: finalStatus,
            pnl: oc.profit,
            closePrice: oc.current_spot,
          }),
        }).catch(() => undefined);
        anyReconciled = true;
      } else if (pt) {
        const finalStatus: AutoTradeRecord['status'] = pt.profit >= 0 ? 'CLOSED_TP' : 'CLOSED_SL';
        await fetch('/api/auto-trade/settle', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            tradeId: t.id,
            contractId: cId,
            status: finalStatus,
            pnl: pt.profit,
            closePrice: null,
          }),
        }).catch(() => undefined);
        anyReconciled = true;
      }
    }

    return anyReconciled;
  }, []);

  const fetchBackendData = useCallback(async () => {
    try {
      const [stRes, trRes, evRes, lesRes] = await Promise.all([
        fetch('/api/auto-trade/status'),
        fetch('/api/auto-trade/trades'),
        fetch('/api/auto-trade/evaluations'),
        fetch(`/api/auto-trade/lessons?symbol=${encodeURIComponent(formSymbol)}&direction=${formDirection}`),
      ]);
      if (stRes.ok) {
        const data = (await stRes.json()) as {enabled: boolean; demoBalance: number; openTradesCount: number};
        setAutoScannerEnabled(data.enabled);
        setScannerDemoBalance(data.demoBalance);
        setScannerOpenCount(data.openTradesCount);
      }
      if (trRes.ok) {
        const data = (await trRes.json()) as {trades: AutoTradeRecord[]};
        const list = data.trades || [];
        const didReconcile = await reconcileSettledContracts(list);
        if (didReconcile) {
          const refreshed = await fetch('/api/auto-trade/trades');
          if (refreshed.ok) {
            const refreshedData = (await refreshed.json()) as {trades: AutoTradeRecord[]};
            setTrades(refreshedData.trades || []);
          } else {
            setTrades(list);
          }
        } else {
          setTrades(list);
        }
      }
      if (evRes.ok) {
        const data = (await evRes.json()) as {evaluations: AIPositionEvaluation[]};
        setEvalHistory(data.evaluations || []);
      }
      if (lesRes.ok) {
        const data = (await lesRes.json()) as {lessons: TradeLesson[]};
        setLossLessons(data.lessons || []);
      }
    } catch {
      // ignore transient network errors
    }
  }, [formSymbol, formDirection, reconcileSettledContracts]);

  useEffect(() => {
    fetchBackendData();
    const id = setInterval(fetchBackendData, 6000);
    return () => clearInterval(id);
  }, [fetchBackendData]);

  useEffect(() => {
    const unsubPt = derivClient.onProfitTableChange(() => {
      fetchBackendData();
    });
    return () => unsubPt();
  }, [fetchBackendData]);

  const handleCloseJournalTrade = async (t: AutoTradeRecord) => {
    setClosingTradeId(t.id);
    try {
      let closePrice: number | undefined;
      let pnl: number | undefined;
      let status: AutoTradeRecord['status'] | undefined;

      if (t.contractId != null) {
        const openSnap = derivClient.getOpenContracts().find((c) => c.contract_id === t.contractId);
        if (openSnap && openSnap.is_sold === 0 && openSnap.is_expired === 0) {
          await derivClient.sellContract(t.contractId, 0);
          const afterSell = derivClient.getOpenContracts().find((c) => c.contract_id === t.contractId);
          if (afterSell) {
            pnl = afterSell.profit;
            closePrice = afterSell.current_spot ?? undefined;
            status = afterSell.profit >= 0 ? 'CLOSED_TP' : 'CLOSED_MANUAL';
          }
        } else if (openSnap && (openSnap.is_sold === 1 || openSnap.is_expired === 1)) {
          pnl = openSnap.profit;
          closePrice = openSnap.current_spot ?? undefined;
          status = openSnap.profit >= 0 ? 'CLOSED_TP' : 'CLOSED_SL';
        } else {
          const pt = derivClient.getProfitTable().find((p) => p.contract_id === t.contractId);
          if (pt) {
            pnl = pt.profit;
            status = pt.profit >= 0 ? 'CLOSED_TP' : 'CLOSED_SL';
          }
        }
      }

      await fetch(`/api/auto-trade/trades/${encodeURIComponent(t.id)}/close`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({closePrice, pnl, status}),
      });
      await fetchBackendData();
      derivClient.refreshPortfolioAndBalance();
      window.dispatchEvent(new CustomEvent('lomstrade:trades-updated'));
    } finally {
      setClosingTradeId(null);
    }
  };

  const handleCloseDerivContract = async (contractId: number) => {
    setClosingContractId(contractId);
    try {
      await derivClient.sellContract(contractId, 0);
      derivClient.refreshPortfolioAndBalance();
      await fetchBackendData();
      window.dispatchEvent(new CustomEvent('lomstrade:trades-updated'));
    } finally {
      setClosingContractId(null);
    }
  };

  const handleSwitchMode = (mode: 'DEMO' | 'REAL') => {
    derivClient.setAccountMode(mode);
    setAccountMode(mode);
    setDerivBalance(derivClient.getBalance());
    setDerivCurrency(derivClient.getCurrency());
  };

  const handleToggleAutoScanner = async () => {
    setToggleLoading(true);
    try {
      const res = await fetch('/api/auto-trade/toggle', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({enabled: !autoScannerEnabled}),
      });
      if (res.ok) {
        const data = (await res.json()) as {enabled: boolean; demoBalance: number; openTradesCount: number};
        setAutoScannerEnabled(data.enabled);
        setScannerDemoBalance(data.demoBalance);
        setScannerOpenCount(data.openTradesCount);
        await fetchBackendData();
      }
    } finally {
      setToggleLoading(false);
    }
  };

  const buildCandidateFromForm = (overrideDirection?: 'BUY' | 'SELL', overrideSymbol?: string): CandidatePositionInput => {
    const sym = overrideSymbol || formSymbol;
    const assetMeta = TRADABLE_ASSETS.find((a) => a.symbol === sym);
    const parseOptNum = (v: string) => {
      const n = Number(v);
      return v.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
    };

    return {
      id: `cand_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      symbol: sym,
      displayName: assetMeta?.label || sym,
      direction: overrideDirection || formDirection,
      timeframe: formTimeframe,
      stakeUsd: Math.max(0.35, Number(formStake) || 5),
      executionMode: formExecutionMode,
      multiplier: formMultiplier,
      desiredEntryPrice: parseOptNum(formDesiredEntry),
      desiredStopLoss: parseOptNum(formDesiredSL),
      desiredTakeProfit: parseOptNum(formDesiredTP),
      userNote: formNote.trim() || undefined,
      clientSpotPrice: sym === activeSymbol ? latestObservedPrice : null,
    };
  };

  const handleAddCandidate = (dir?: 'BUY' | 'SELL') => {
    const item = buildCandidateFromForm(dir);
    setCandidates((prev) => [...prev, item].slice(0, 10));
    setAnalyzeError(null);
  };

  const handleAddBothDirections = () => {
    const buyItem = buildCandidateFromForm('BUY');
    const sellItem = buildCandidateFromForm('SELL');
    setCandidates((prev) => [...prev, buyItem, sellItem].slice(0, 10));
    setAnalyzeError(null);
  };

  const handleAddMultiAssetPreset = () => {
    const presets: CandidatePositionInput[] = [
      buildCandidateFromForm('BUY', 'BTCUSD'),
      buildCandidateFromForm('SELL', 'BTCUSD'),
      buildCandidateFromForm('BUY', 'XAUUSD'),
      buildCandidateFromForm('BUY', 'EURUSD'),
    ];
    setCandidates(presets);
    setAnalyzeError(null);
  };

  const handleRemoveCandidate = (id: string) => {
    setCandidates((prev) => prev.filter((c) => c.id !== id));
  };

  const executeValidatedEvaluation = async (ev: AIPositionEvaluation): Promise<AIPositionEvaluation> => {
    if (!ev.shouldExecute || ev.winRatePct < 80 || ev.correlationBlocked) {
      return ev;
    }

    const derivSym = getDerivSymbol(ev.symbol);
    const assetMeta = TRADABLE_ASSETS.find((a) => a.symbol === ev.symbol || a.derivSymbol === ev.symbol);
    const stake = Math.max(0.35, ev.stakeUsd);
    const isBuy = ev.direction === 'BUY';

    const activeLock = derivClient.hasActivePositionOnMarket(derivSym);
    if (activeLock.locked) {
      return {
        ...ev,
        shouldExecute: false,
        executionStatus: 'BLOCKED_CORRELATION',
        executionMessage: `Position personnelle déjà ouverte sur ${activeLock.marketKey}. Impossible de trader ce marché une deuxième fois tant qu'il n'est pas fermé.`,
      };
    }

    const liqBalance = derivClient.getLiquidationBalance();
    if (stake > liqBalance) {
      return {
        ...ev,
        shouldExecute: false,
        executionStatus: 'EXECUTION_FAILED',
        executionMessage: `Mise ($${stake.toFixed(2)}) supérieure à votre solde en liquidation ($${liqBalance.toFixed(2)} ${derivClient.getCurrency()}).`,
      };
    }

    // Try executing on Deriv (Demo or Real depending on active accountMode)
    let buyRes = await derivClient.buyContract(
      '',
      stake,
      ev.executionMode === 'MULTIPLIER_SL_TP'
        ? {
            symbol: derivSym,
            contract_type: isBuy ? 'MULTUP' : 'MULTDOWN',
            payout: stake + ev.proposedTakeProfitUsd,
            multiplier: formMultiplier,
            limit_order: {
              stop_loss: ev.proposedStopLossUsd,
              take_profit: ev.proposedTakeProfitUsd,
            },
          }
        : {
            symbol: derivSym,
            contract_type: isBuy ? 'CALL' : 'PUT',
            duration: assetMeta?.defaultDuration ?? 15,
            duration_unit: assetMeta?.defaultDurationUnit ?? 'm',
            payout: Number((stake * 1.92).toFixed(2)),
          }
    );

    // If Multiplier failed because symbol/account only accepts Rise/Fall Options on live Deriv, fallback to CALL/PUT if live synced
    if (!buyRes.ok && ev.executionMode === 'MULTIPLIER_SL_TP' && derivClient.isLiveSyncedWithDeriv()) {
      buyRes = await derivClient.buyContract('', stake, {
        symbol: derivSym,
        contract_type: isBuy ? 'CALL' : 'PUT',
        duration: assetMeta?.defaultDuration ?? 15,
        duration_unit: assetMeta?.defaultDurationUnit ?? 'm',
        payout: Number((stake * 1.92).toFixed(2)),
      });
    }

    const executionStatus: AIPositionEvaluation['executionStatus'] = buyRes.ok
      ? 'TRIGGERED'
      : 'EXECUTION_FAILED';
    const executionMessage = buyRes.ok
      ? `Trade déclenché automatiquement en mode ${accountMode === 'REAL' ? 'RÉEL' : 'DÉMO'} (Contrat #${buyRes.contractId ?? '—'})`
      : buyRes.error || "Impossible d'exécuter l'ordre sur Deriv.";

    // Persist execution status & trade record on backend
    await fetch('/api/auto-trade/record', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        evaluationId: ev.id,
        executionStatus,
        contractId: buyRes.contractId ?? null,
        executionMessage,
        symbol: ev.symbol,
        timeframe: ev.timeframe,
        direction: ev.direction,
        accountMode,
        entryPrice: ev.recommendedEntryPrice,
        stopLoss: ev.proposedStopLoss,
        takeProfit: ev.proposedTakeProfit,
        stake,
        riskAmount: ev.proposedStopLossUsd,
        winRatePct: ev.winRatePct,
        explanation: ev.explanation,
        source: `IA ≥80% (${ev.winRatePct}% · ${accountMode})`,
      }),
    }).catch(() => undefined);
    if (buyRes.ok) {
      window.dispatchEvent(new CustomEvent('lomstrade:trades-updated'));
    }

    // Watch contract settlement in background to update final PnL
    if (buyRes.ok && buyRes.contractId) {
      const cId = buyRes.contractId;
      derivClient
        .waitForContractSettlement(cId, 180_000)
        .then((settled) => {
          if (!settled) return;
          const finalStatus: AutoTradeRecord['status'] =
            settled.profit >= 0 ? 'CLOSED_TP' : 'CLOSED_SL';
          fetch('/api/auto-trade/settle', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              contractId: cId,
              status: finalStatus,
              pnl: settled.profit,
              closePrice: settled.current_spot,
            }),
          })
            .then(() => fetchBackendData())
            .catch(() => undefined);
        })
        .catch(() => undefined);
    }

    return {
      ...ev,
      executionStatus,
      contractId: buyRes.contractId ?? null,
      executionMessage,
    };
  };

  const handleAnalyzeAndExecute = async () => {
    const queue = candidates.length > 0 ? candidates : [buildCandidateFromForm()];
    setAnalyzing(true);
    setAnalyzeError(null);

    try {
      // Enrich non-core Deriv symbols with live candles from derivClient so Gemini analyzes real data
      const enrichedQueue = await Promise.all(
        queue.map(async (item) => {
          if (isCoreQuantSymbol(item.symbol)) {
            const spot =
              item.clientSpotPrice ??
              (item.symbol === activeSymbol ? latestObservedPrice : null);
            return {...item, clientSpotPrice: spot};
          }
          const derivSym = getDerivSymbol(item.symbol);
          const granMap: Record<Timeframe, number> = {
            M1: 60,
            M5: 300,
            M15: 900,
            M45: 900,
            H1: 3600,
            H4: 14400,
            D1: 86400,
            W1: 86400,
          };
          const candles = await derivClient.fetchCandlesHistory(derivSym, granMap[item.timeframe] || 900, 120).catch(() => []);
          const lastClose = candles.length > 0 ? candles[candles.length - 1].close : null;
          return {
            ...item,
            clientCandles: candles,
            clientSpotPrice: item.clientSpotPrice ?? lastClose,
          };
        })
      );

      // Collect live open positions on currently OPEN markets (closed-market contracts count as null/0 slots until reopen)
      const liveOpenContracts = derivClient
        .getOpenContracts()
        .filter((c) => c.is_sold === 0 && c.is_expired === 0 && derivClient.isSymbolMarketOpen(c.symbol))
        .map<OpenPositionRef>((c) => ({
          symbol: c.symbol,
          direction: c.contract_type === 'PUT' || c.contract_type === 'MULTDOWN' ? 'SELL' : 'BUY',
          source: `Deriv Contrat #${c.contract_id}`,
          contractId: c.contract_id,
        }));

      const botOpenPositions = autonomousTrader
        .getState()
        .activePositions.filter((p) => !p.isMarketClosed)
        .map<OpenPositionRef>((p) => ({
          symbol: p.symbol,
          direction: p.direction === 'DOWN' ? 'SELL' : 'BUY',
          source: `Bot Autonome #${p.contractId}`,
          contractId: p.contractId,
        }));

      const openPositions: OpenPositionRef[] = [...liveOpenContracts, ...botOpenPositions];

      const res = await fetch('/api/auto-trade/analyze-positions', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          candidates: enrichedQueue,
          accountMode,
          openPositions,
        }),
      });

      const data = (await res.json()) as {evaluations?: AIPositionEvaluation[]; error?: string};
      if (!res.ok || !data.evaluations) {
        setAnalyzeError(data.error || "Impossible d'analyser les positions.");
        return;
      }

      // Execute ONLY if winRate >= 80%, shouldExecute === true, and NO correlation conflict
      const finalized: AIPositionEvaluation[] = [];
      for (const ev of data.evaluations) {
        if (ev.correlationBlocked || ev.executionStatus === 'BLOCKED_CORRELATION') {
          finalized.push({
            ...ev,
            shouldExecute: false,
            executionStatus: 'BLOCKED_CORRELATION',
            executionMessage:
              ev.correlationReason ||
              `Refusé par règle de corrélation : une position ou tendance corrélée part en sens contraire (même si taux ${ev.winRatePct}%).`,
          });
        } else if (ev.winRatePct >= 80 && ev.shouldExecute) {
          finalized.push(await executeValidatedEvaluation(ev));
        } else {
          finalized.push({
            ...ev,
            executionStatus: 'SKIPPED_UNDER_80',
            executionMessage: `Non déclenché : taux de réussite scalping (${ev.winRatePct}%) inférieur au minimum mérité de 80 %.`,
          });
        }
      }

      setLatestEvaluations(finalized);
      await fetchBackendData();
    } catch (err) {
      setAnalyzeError(`Erreur lors de l'analyse : ${(err as Error).message}`);
    } finally {
      setAnalyzing(false);
    }
  };

  const isReal = accountMode === 'REAL';
  const isLiveSynced = derivClient.isLiveSyncedWithDeriv();

  return (
    <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-5">
      {/* Header: Title + Demo / Real Switcher + Balance */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-xl border ${isReal ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' : 'bg-teal-500/15 border-teal-500/30 text-teal-300'}`}>
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                Trading Automatique Scalping IA ({isReal ? 'Compte Réel Deriv' : 'Compte Démo Deriv'})
              </h2>
              <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                isReal
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-teal-500/20 text-teal-300 border-teal-500/40'
              }`}>
                TRIPLE VÉRIF · ≥ 80 % MÉRITÉ
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Mode Scalpeur : l&apos;IA réfléchit en 3 passes (Structure, Pièges/Macro, Mémoire des pertes &amp; Corrélation). Refus strict si une corrélation part en sens contraire, même avec un taux élevé.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Demo / Real Account Mode Switcher */}
          <div className="flex items-center p-0.5 rounded-xl bg-[#060B16] border border-[#1A2942]">
            <button
              type="button"
              onClick={() => handleSwitchMode('DEMO')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                !isReal ? 'bg-teal-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              Démo
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('REAL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                isReal ? 'bg-emerald-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              Réel
            </button>
          </div>

          <div className="text-right font-mono tabular-nums">
            <div className="text-[11px] text-slate-400 flex items-center justify-end gap-1">
              {isReal ? <ShieldCheck className="w-3 h-3 text-emerald-400" /> : <ShieldAlert className="w-3 h-3 text-teal-400" />}
              <span>{isReal ? `Solde Réel (${derivAuth.loginid})` : isLiveSynced ? `Démo Deriv (${derivAuth.loginid})` : 'Solde Démo'}</span>
            </div>
            <div className={`text-base font-bold ${isReal ? 'text-emerald-400' : 'text-teal-400'}`}>
              ${derivBalance.toFixed(2)} {derivCurrency}
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleAutoScanner}
            disabled={toggleLoading}
            title="Optionnel : active un scan automatique M5 en simulation serveur ($1000) sans toucher au solde Deriv"
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-semibold text-xs transition-colors min-h-[38px] border cursor-pointer ${
              autoScannerEnabled
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-300 hover:bg-rose-500/30'
                : 'bg-[#0A1324] border-[#1A2942] text-slate-300 hover:border-teal-500/40 hover:text-white'
            }`}
          >
            {autoScannerEnabled ? <StopCircle className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 text-teal-400" />}
            <span>{autoScannerEnabled ? 'Stop Scan Continu M5' : 'Scan Continu M5 (Sim.)'}</span>
          </button>
        </div>
      </div>

      {/* Real Mode Authorization Warning if not synced */}
      {isReal && !isLiveSynced && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>
              <strong>Compte Réel sélectionné :</strong>{' '}
              {derivStatus === 'ERROR'
                ? 'Jeton Deriv rejeté. Vérifiez votre jeton Réel (scope Commerce) avant le déclenchement.'
                : derivAuth.is_virtual === 1
                  ? 'Le jeton actuel est lié au compte Démo. Ajoutez votre jeton Réel pour exécuter en argent réel.'
                  : 'Connexion Deriv en cours pour autoriser les ordres Réels…'}
            </span>
          </div>
          {onOpenDerivSettings && (
            <button
              type="button"
              onClick={onOpenDerivSettings}
              className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Configurer Jeton Réel
            </button>
          )}
        </div>
      )}

      {autoScannerEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-teal-500/10 border border-teal-500/30 text-xs text-teal-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-teal-400" />
            <span>
              <strong>Scan Continu M5 actif (Simulation serveur uniquement) :</strong> surveille BTC, Or &amp; EUR toutes les 12s sur un capital virtuel dédié (${scannerDemoBalance.toFixed(2)} USD · {scannerOpenCount} ouverte(s)) — sans débiter votre portefeuille Deriv.
            </span>
          </div>
          <button
            type="button"
            onClick={handleToggleAutoScanner}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 font-bold text-[11px] cursor-pointer"
          >
            Désactiver
          </button>
        </div>
      )}

      {/* Live Deriv Open Contracts Notice (explains engaged balance & closed-market exclusion) */}
      {liveOpenContracts.length > 0 && (() => {
        const closedContractsCount = liveOpenContracts.filter((c) => !derivClient.isSymbolMarketOpen(c.symbol)).length;
        const activeContractsCount = liveOpenContracts.length - closedContractsCount;
        const freeSlots = Math.max(0, 3 - activeContractsCount);
        return (
          <div className="rounded-xl bg-sky-950/25 border border-sky-500/40 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sky-300">
                  Positions Deriv en cours ({activeContractsCount}/3 actives) · Capital engagé : $
                  {liveOpenContracts.reduce((sum, c) => sum + c.buy_price, 0).toFixed(2)} {derivCurrency}
                </span>
                {closedContractsCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold">
                    {closedContractsCount} marché fermé = comptée 0 ({freeSlots} places libres à trader)
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-400">
                Votre solde reflète les mises actuellement engagées sur Deriv jusqu&apos;à clôture.
              </span>
            </div>
            <div className="space-y-1.5">
              {liveOpenContracts.map((c) => {
                const isClosed = !derivClient.isSymbolMarketOpen(c.symbol);
                return (
                  <div
                    key={c.contract_id}
                    className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#060B16] border text-xs font-mono ${
                      isClosed ? 'border-amber-500/40' : 'border-[#1A2942]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-white">{c.symbol}</span>
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold">
                        {c.contract_type}
                      </span>
                      {isClosed && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                          MARCHÉ FERMÉ · COMPTE 0
                        </span>
                      )}
                      <span className="text-slate-400">#{c.contract_id}</span>
                      <span className="text-slate-400">Mise ${c.buy_price.toFixed(2)}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className={`font-bold ${c.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {c.profit >= 0 ? '+' : ''}${c.profit.toFixed(2)}
                      </span>
                      {!isClosed && (
                        <button
                          type="button"
                          disabled={closingContractId === c.contract_id}
                          onClick={() => handleCloseDerivContract(c.contract_id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-300 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {closingContractId === c.contract_id ? 'Fermeture…' : 'Clôturer'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* STEP 1: Candidate Positions Builder ("Il met tous les positions possibles") */}
      <div className="rounded-xl bg-[#060B16] border border-[#1A2942] p-3.5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="w-4 h-4 text-teal-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              1. Configurer vos positions possibles
            </h3>
            <span className="px-2 py-0.5 rounded bg-teal-500/15 border border-teal-500/35 text-[10px] font-mono font-bold text-teal-300">
              Règle Risque : {botRiskPercent}% (${Math.max(formExecutionMode === 'MULTIPLIER_SL_TP' ? 1 : 0.35, (derivBalance * botRiskPercent) / 100).toFixed(2)}) · Bot ≥ {botMinConfidence}%
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleAddBothDirections}
              className="px-2.5 py-1 rounded-lg bg-[#0D1829] border border-[#1A2942] hover:border-teal-500/40 text-[11px] font-medium text-teal-300 cursor-pointer"
            >
              + Ajouter Achat &amp; Vente
            </button>
            <button
              type="button"
              onClick={handleAddMultiAssetPreset}
              className="px-2.5 py-1 rounded-lg bg-[#0D1829] border border-[#1A2942] hover:border-teal-500/40 text-[11px] font-medium text-slate-300 cursor-pointer"
            >
              Preset Multi-Actifs
            </button>
          </div>
        </div>

        {/* Form Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {/* Asset */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400 font-medium">Actif</label>
            <select
              value={formSymbol}
              onChange={(e) => setFormSymbol(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-semibold text-white min-h-[38px]"
            >
              {buildMarketCatalog(discoveredSymbols).map((item) => (
                <option key={item.derivSymbol} value={item.symbol}>
                  [{CATEGORY_LABELS_FR[item.category]}] {item.displayName}{item.isOpen ? '' : ' (Fermé)'}
                </option>
              ))}
            </select>
          </div>

          {/* Direction */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400 font-medium">Position envisagée</label>
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#0D1829] border border-[#1A2942] min-h-[38px]">
              <button
                type="button"
                onClick={() => setFormDirection('BUY')}
                className={`flex items-center justify-center gap-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  formDirection === 'BUY'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                ACHAT
              </button>
              <button
                type="button"
                onClick={() => setFormDirection('SELL')}
                className={`flex items-center justify-center gap-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  formDirection === 'SELL'
                    ? 'bg-rose-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <TrendingDown className="w-3.5 h-3.5" />
                VENTE
              </button>
            </div>
          </div>

          {/* Timeframe */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400 font-medium">Unité de temps</label>
            <select
              value={formTimeframe}
              onChange={(e) => setFormTimeframe(e.target.value as Timeframe)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-mono font-bold text-white min-h-[38px]"
            >
              {TIMEFRAME_OPTIONS.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>

          {/* Stake USD */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400 font-medium flex items-center justify-between gap-1">
              <span>Mise (USD)</span>
              <button
                type="button"
                onClick={() => {
                  const minS = formExecutionMode === 'MULTIPLIER_SL_TP' ? 1 : 0.35;
                  setStakeManuallyEdited(false);
                  setFormStake(Number(Math.max(minS, (derivBalance * botRiskPercent) / 100).toFixed(2)));
                }}
                className="text-[10px] text-teal-400 hover:underline cursor-pointer font-mono"
                title="Appliquer la fraction du solde configurée dans Règles d'Exécution & Gestion du Risque"
              >
                Règle {botRiskPercent}% (${Math.max(formExecutionMode === 'MULTIPLIER_SL_TP' ? 1 : 0.35, (derivBalance * botRiskPercent) / 100).toFixed(2)})
              </button>
            </label>
            <input
              type="number"
              min="0.35"
              step="0.5"
              value={formStake}
              onChange={(e) => {
                setStakeManuallyEdited(true);
                setFormStake(Math.max(0.35, Number(e.target.value) || 1));
              }}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-mono font-bold text-white min-h-[38px]"
            />
          </div>

          {/* Contract Mode */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400 font-medium">Exécution Deriv</label>
            <select
              value={formExecutionMode}
              onChange={(e) => setFormExecutionMode(e.target.value as 'MULTIPLIER_SL_TP' | 'RISE_FALL_OPTIONS')}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-semibold text-white min-h-[38px]"
            >
              <option value="MULTIPLIER_SL_TP">Multiplier (SL/TP x{formMultiplier})</option>
              <option value="RISE_FALL_OPTIONS">Option (Hausse/Baisse)</option>
            </select>
          </div>
        </div>

        {/* Optional desired Entry / SL / TP & Note */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowOptionalLevels((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-teal-300 cursor-pointer"
          >
            {showOptionalLevels ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>Niveaux souhaités (Entrée / SL / TP) &amp; Multiplicateur (optionnel — l&apos;IA proposera SL &amp; TP)</span>
          </button>

          {showOptionalLevels && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 mt-2.5">
              <div>
                <label className="text-[10px] text-slate-400">Multiplicateur</label>
                <select
                  value={formMultiplier}
                  onChange={(e) => setFormMultiplier(Number(e.target.value))}
                  className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-mono text-white"
                >
                  {[20, 50, 100, 200, 400].map((m) => (
                    <option key={m} value={m}>
                      x{m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Entrée visée (opt.)</label>
                <input
                  type="number"
                  step="any"
                  placeholder="Prix marché"
                  value={formDesiredEntry}
                  onChange={(e) => setFormDesiredEntry(e.target.value)}
                  className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Stop Loss souhaité (opt.)</label>
                <input
                  type="number"
                  step="any"
                  placeholder="Calculé par IA"
                  value={formDesiredSL}
                  onChange={(e) => setFormDesiredSL(e.target.value)}
                  className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Take Profit souhaité (opt.)</label>
                <input
                  type="number"
                  step="any"
                  placeholder="Calculé par IA"
                  value={formDesiredTP}
                  onChange={(e) => setFormDesiredTP(e.target.value)}
                  className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Votre idée / contexte (opt.)</label>
                <input
                  type="text"
                  placeholder="Ex: Rebond sur support"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs text-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* Add & Analyze Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1A2942]">
          <button
            type="button"
            onClick={() => handleAddCandidate()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D1829] border border-[#1A2942] hover:border-teal-500/50 text-xs font-semibold text-white cursor-pointer min-h-[40px]"
          >
            <Plus className="w-4 h-4 text-teal-400" />
            <span>Ajouter à la liste des positions</span>
          </button>

          <button
            type="button"
            disabled={analyzing}
            onClick={handleAnalyzeAndExecute}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-60 text-slate-950 font-bold text-xs shadow-lg transition-colors cursor-pointer min-h-[40px]"
          >
            {analyzing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Analyse IA en cours…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>
                  Analyser {candidates.length > 0 ? `(${candidates.length} position${candidates.length > 1 ? 's' : ''})` : 'la position'} &amp; Déclencher si ≥ 80 %
                </span>
              </>
            )}
          </button>
        </div>

        {/* Queued Candidate Positions Pills/Rows */}
        {candidates.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[#1A2942]">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Positions possibles prêtes pour l&apos;analyse IA ({candidates.length}/10) :</span>
              <button
                type="button"
                onClick={() => setCandidates([])}
                className="text-rose-400 hover:text-rose-300 cursor-pointer"
              >
                Tout effacer
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {candidates.map((c) => (
                <div
                  key={c.id}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0D1829] border border-[#1A2942] text-xs font-mono"
                >
                  <span className="font-bold text-white">{c.symbol}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      c.direction === 'BUY'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {c.direction === 'BUY' ? 'ACHAT' : 'VENTE'}
                  </span>
                  <span className="text-slate-400">{c.timeframe}</span>
                  <span className="text-teal-300">${c.stakeUsd.toFixed(2)}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveCandidate(c.id)}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    aria-label="Retirer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Analysis Error Banner */}
      {analyzeError && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
          <XCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{analyzeError}</span>
        </div>
      )}

      {/* STEP 2: AI Evaluation Results (Win Rate %, Proposed TP/SL, Auto-Execution >= 80% or Rejection Explanation) */}
      {latestEvaluations.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <Zap className="w-4 h-4 text-teal-400" />
              <span>2. Verdict de l&apos;Intelligence Artificielle ({latestEvaluations.length})</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-400">
              Règle stricte : ≥ 80 % = Déclenchement immédiat · &lt; 80 % = Refus expliqué
            </span>
          </div>

          <div className="space-y-3">
            {latestEvaluations.map((ev) => {
              const isTriggered = ev.executionStatus === 'TRIGGERED';
              const isFailed = ev.executionStatus === 'EXECUTION_FAILED';
              const isCorrBlocked = ev.correlationBlocked || ev.executionStatus === 'BLOCKED_CORRELATION';
              const isApproved = ev.winRatePct >= 80 && !isCorrBlocked;

              return (
                <div
                  key={ev.id}
                  className={`rounded-xl p-4 border space-y-3 ${
                    isTriggered
                      ? 'bg-emerald-950/20 border-emerald-500/50'
                      : isFailed
                        ? 'bg-amber-950/20 border-amber-500/50'
                        : isCorrBlocked
                          ? 'bg-rose-950/25 border-rose-500/60'
                          : 'bg-[#060B16] border-rose-500/40'
                  }`}
                >
                  {/* Top Summary Row */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{ev.displayName}</span>
                      <span className="text-xs font-mono text-slate-400">({ev.timeframe})</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${
                          ev.direction === 'BUY'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        }`}
                      >
                        {ev.direction === 'BUY' ? 'ACHAT (BUY)' : 'VENTE (SELL)'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#0D1829] border border-[#1A2942] text-[10px] font-mono text-slate-300">
                        {ev.accountMode === 'REAL' ? 'RÉEL' : 'DÉMO'} · Mise ${ev.stakeUsd.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        className={`px-3 py-1 rounded-lg border font-mono text-xs font-bold ${
                          ev.winRatePct >= 80
                            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                            : 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                        }`}
                      >
                        Taux de réussite : {ev.winRatePct} %
                      </div>

                      {isCorrBlocked ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500 text-white text-xs font-bold">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          REFUS CORRÉLATION CONTRAIRE
                        </span>
                      ) : isTriggered ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          TRADE DÉCLENCHÉ
                        </span>
                      ) : isFailed ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          VALIDÉ ({ev.winRatePct}%) · NON EXÉCUTÉ
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold">
                          <XCircle className="w-3.5 h-3.5" />
                          NE PAS TRADER (&lt; 80 %)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Win Rate Bar with 80% threshold marker */}
                  <div className="space-y-1">
                    <div className="relative h-2 rounded-full bg-[#0D1829] overflow-hidden border border-[#1A2942]">
                      <div
                        className={`h-full transition-all ${
                          isCorrBlocked
                            ? 'bg-rose-500'
                            : isApproved
                              ? 'bg-emerald-500'
                              : ev.winRatePct >= 60
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                        }`}
                        style={{width: `${ev.winRatePct}%`}}
                      />
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-white/80"
                        style={{left: '80%'}}
                        title="Seuil minimum de déclenchement : 80 %"
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-slate-500">
                      <span>0 %</span>
                      <span className="text-slate-300">Seuil mérité : 80 % (hors conflit de corrélation)</span>
                      <span>100 %</span>
                    </div>
                  </div>

                  {/* Proposed Entry, Stop Loss & Take Profit */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
                    <div className="p-2.5 rounded-lg bg-[#0D1829] border border-[#1A2942]">
                      <div className="text-[10px] text-slate-400 font-sans">Entrée recommandée</div>
                      <div className="font-bold text-white mt-0.5">
                        {formatDynamicPrice(ev.symbol, ev.recommendedEntryPrice)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0D1829] border border-rose-500/30">
                      <div className="text-[10px] text-rose-300 font-sans">Stop Loss proposé</div>
                      <div className="font-bold text-rose-400 mt-0.5">
                        {formatDynamicPrice(ev.symbol, ev.proposedStopLoss)}{' '}
                        <span className="text-[10px]">(-${ev.proposedStopLossUsd.toFixed(2)})</span>
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0D1829] border border-emerald-500/30">
                      <div className="text-[10px] text-emerald-300 font-sans">Take Profit proposé</div>
                      <div className="font-bold text-emerald-400 mt-0.5">
                        {formatDynamicPrice(ev.symbol, ev.proposedTakeProfit)}{' '}
                        <span className="text-[10px]">(+${ev.proposedTakeProfitUsd.toFixed(2)})</span>
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0D1829] border border-[#1A2942]">
                      <div className="text-[10px] text-slate-400 font-sans">Ratio R:R</div>
                      <div className="font-bold text-teal-300 mt-0.5">{ev.riskRewardRatio}</div>
                    </div>
                  </div>

                  {/* Past Loss Lesson Alert if relevant */}
                  {ev.pastErrorsWarning && (
                    <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                      <strong>Mémoire des Pertes :</strong> {ev.pastErrorsWarning}
                    </div>
                  )}

                  {/* Execution Status Notice */}
                  {ev.executionMessage && (
                    <div
                      className={`px-3 py-2 rounded-lg text-xs font-medium ${
                        isTriggered
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : isFailed
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                      }`}
                    >
                      {ev.executionMessage}
                    </div>
                  )}

                  {/* Triple Verification Scalper Passes */}
                  {ev.tripleCheck && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                      <div className="p-2.5 rounded-lg bg-[#0D1829] border border-[#1A2942]">
                        <div className="font-bold text-teal-300 mb-0.5">Réflexion 1 · Structure &amp; Flux</div>
                        <div className="text-slate-300 leading-snug">{ev.tripleCheck.pass1StructureAndFlow}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#0D1829] border border-[#1A2942]">
                        <div className="font-bold text-amber-300 mb-0.5">Réflexion 2 · Pièges &amp; Macro</div>
                        <div className="text-slate-300 leading-snug">{ev.tripleCheck.pass2TrapsAndMacro}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#0D1829] border border-[#1A2942]">
                        <div className="font-bold text-sky-300 mb-0.5">Réflexion 3 · Pertes &amp; Corrélation</div>
                        <div className="text-slate-300 leading-snug">{ev.tripleCheck.pass3MemoryAndCorrelation}</div>
                      </div>
                    </div>
                  )}

                  {/* Detailed AI Explanation (Why triggered OR Why NOT to trade) */}
                  <div className="p-3 rounded-lg bg-[#0D1829] border border-[#1A2942] space-y-2">
                    <div className="text-xs font-bold text-white">
                      {isCorrBlocked
                        ? 'Pourquoi la position est refusée (Conflit de corrélation) :'
                        : isApproved
                          ? 'Pourquoi le trade a été déclenché :'
                          : 'Pourquoi il ne faut pas trader cette position (Raison) :'}
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">{ev.explanation}</p>
                    {ev.keyFactors.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ev.keyFactors.map((f, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded bg-[#060B16] border border-[#1A2942] text-[10px] text-slate-300"
                          >
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 3: Persistent Journal of Automated Trades, AI Decisions & Loss Lessons */}
      <div className="space-y-3 pt-2 border-t border-[#1A2942]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setJournalTab('TRADES')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                journalTab === 'TRADES'
                  ? 'bg-teal-500 text-slate-950'
                  : 'bg-[#0A1324] text-slate-300 hover:text-white'
              }`}
            >
              Journal des trades ({trades.length})
            </button>
            <button
              type="button"
              onClick={() => setJournalTab('ANALYSES')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                journalTab === 'ANALYSES'
                  ? 'bg-teal-500 text-slate-950'
                  : 'bg-[#0A1324] text-slate-300 hover:text-white'
              }`}
            >
              Décisions &amp; Refus IA ({evalHistory.length})
            </button>
            <button
              type="button"
              onClick={() => setJournalTab('LESSONS')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                journalTab === 'LESSONS'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#0A1324] text-slate-300 hover:text-white'
              }`}
            >
              Leçons Pertes ({lossLessons.length})
            </button>
          </div>

          <button
            type="button"
            onClick={fetchBackendData}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
            title="Actualiser le journal"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {journalTab === 'TRADES' ? (
          trades.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Aucun trade automatique exécuté pour le moment. Soumettez vos positions possibles ci-dessus : tout trade avec un taux de réussite IA ≥ 80 % (et sans conflit de corrélation) se déclenchera automatiquement.
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {trades.map((t) => {
                const isOpen = t.status === 'OPEN';
                const isTp = t.status === 'CLOSED_TP';
                const liveContract = t.contractId != null
                  ? liveOpenContracts.find((c) => c.contract_id === t.contractId)
                  : undefined;
                const displaySpot = liveContract?.current_spot ?? t.currentPrice ?? null;
                const floatingPnl = isOpen
                  ? liveContract
                    ? liveContract.profit
                    : t.unrealizedPnl ?? null
                  : null;
                const statusColor = isOpen
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  : isTp
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30';

                return (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl bg-[#0A1324] border border-[#1A2942] space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-white">
                            {t.symbol} ({t.timeframe})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                              t.direction === 'BUY'
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            }`}
                          >
                            {t.direction}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              t.accountMode === 'REAL'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                            }`}
                          >
                            {t.accountMode === 'REAL' ? 'RÉEL' : t.contractId ? 'DÉMO DERIV' : 'SIMU SERVEUR'}
                          </span>
                          {t.winRatePct != null && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                              IA {t.winRatePct}%
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${statusColor}`}>
                            {t.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Entrée : {formatDynamicPrice(t.symbol, t.entryPrice)} · SL : {formatDynamicPrice(t.symbol, t.stopLoss)} · TP : {formatDynamicPrice(t.symbol, t.takeProfit)}
                          {displaySpot != null && isOpen ? ` · Actuel : ${formatDynamicPrice(t.symbol, displaySpot)}` : ''}
                          {t.contractId ? ` · #${t.contractId}` : ''}
                        </div>
                      </div>

                      <div className="text-right space-y-1">
                        <div className="text-[11px] text-slate-400">Mise : ${t.stake.toFixed(2)}</div>
                        {t.pnl !== null ? (
                          <div className={`font-bold ${t.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(2)}
                          </div>
                        ) : floatingPnl !== null ? (
                          <div className={`font-bold ${floatingPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {floatingPnl >= 0 ? '+' : ''}${floatingPnl.toFixed(2)}{' '}
                            <span className="text-[10px] font-normal text-slate-400">(flottant)</span>
                          </div>
                        ) : (
                          <div className="font-bold text-slate-300">En cours…</div>
                        )}
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-[10px] text-slate-500 font-sans">{formatUtcTime(t.openedAt)}</span>
                          {isOpen && (
                            <button
                              type="button"
                              disabled={closingTradeId === t.id}
                              onClick={() => handleCloseJournalTrade(t)}
                              className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-300 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              {closingTradeId === t.id ? 'Fermeture…' : 'Clôturer'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {t.explanation && (
                      <div className="text-[11px] text-slate-300 bg-[#060B16] border border-[#1A2942] rounded-lg px-2.5 py-2 leading-relaxed">
                        <strong className="text-emerald-300">Raison du déclenchement :</strong> {t.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : journalTab === 'ANALYSES' ? (
          evalHistory.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Aucune analyse IA enregistrée pour le moment.
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {evalHistory.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl bg-[#0A1324] border border-[#1A2942] space-y-1.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-white">{ev.displayName}</span>
                      <span className="text-slate-400">({ev.timeframe})</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          ev.direction === 'BUY' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {ev.direction}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          ev.correlationBlocked
                            ? 'bg-rose-500 text-white'
                            : ev.winRatePct >= 80
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {ev.winRatePct}%{' '}
                        {ev.correlationBlocked
                          ? '· REFUS CORRÉLATION'
                          : ev.winRatePct >= 80
                            ? '· VALIDÉ'
                            : '· REFUSÉ'}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 font-sans">{formatUtcTime(ev.evaluatedAt)}</span>
                  </div>

                  <div className="text-[11px] font-mono text-slate-400">
                    SL : {formatDynamicPrice(ev.symbol, ev.proposedStopLoss)} (-${ev.proposedStopLossUsd.toFixed(2)}) · TP :{' '}
                    {formatDynamicPrice(ev.symbol, ev.proposedTakeProfit)} (+${ev.proposedTakeProfitUsd.toFixed(2)}) · R:R {ev.riskRewardRatio}
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{ev.explanation}</p>
                </div>
              ))}
            </div>
          )
        ) : lossLessons.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Aucune perte enregistrée dans la mémoire d&apos;apprentissage pour le moment. Chaque perte future sera mémorisée pour éviter de répéter les mêmes erreurs d&apos;entrée.
          </p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {lossLessons.map((les) => (
              <div
                key={les.id}
                className="p-3 rounded-xl bg-[#0A1324] border border-amber-500/30 space-y-1 text-xs"
              >
                <div className="flex items-center justify-between gap-2 font-mono">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-white">{les.symbol}</span>
                    <span className="text-slate-400">({les.timeframe})</span>
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                      {les.direction}
                    </span>
                    <span className="text-rose-400 font-bold">-${Math.abs(les.pnl).toFixed(2)}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-sans">{formatUtcTime(les.createdAt)}</span>
                </div>
                <p className="text-[11px] text-amber-200/90 leading-relaxed">{les.lessonSummary}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
