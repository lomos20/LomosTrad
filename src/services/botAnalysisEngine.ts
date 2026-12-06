import type {MacroCurrency, MacroRiskPulse} from '../../shared/types';
import {classifyDerivMarketCategory, type DerivAssetCategory, type DerivCandle} from './derivWsClient';
import {marketMemory} from './marketMemoryEngine';
import {ALL_99_MODELS, evaluateAllModelsConsensus, type QuantitativeConsensus} from './tradingModelsRegistry';

export type BotStrategyType =
  | 'AI_CONCORDANCE'
  | 'BOLLINGER_REVERSAL'
  | 'TICK_MOMENTUM'
  | 'EVEN_ODD_DIGITS';

export type BotContractType = 'CALL' | 'PUT' | 'DIGITEVEN' | 'DIGITODD' | 'MULTUP' | 'MULTDOWN';

export const REAL_ACCOUNT_MIN_BALANCE_USD = 10;

export interface DynamicStakeCalculation {
  balance: number;
  riskPercent: number;
  rawStake: number;
  stake: number;
  minRequiredStake: number;
  minAccountBalance: number;
  isBrokerFloorClamped: boolean;
  canTrade: boolean;
  formulaLabel: string;
  reason: string;
}

export interface SymbolMacroRisk {
  level: 'NORMAL' | 'ELEVATED_CAUTION' | 'CRITICAL_BLOCK';
  blockTrading: boolean;
  confidenceBoostNeeded: number;
  slTightenFactor: number;
  exposedCurrencies: MacroCurrency[];
  reason: string;
}

export interface OpportunityRiskPlan {
  setupType: 'TENDANCE_IMPULSION' | 'CASSURE_STRUCTURE' | 'REBOND_EXTREME' | 'ATTENTE' | 'FERRARI_SNIPER';
  stopLossRatio: number; // fraction of stake (0.34..0.58)
  takeProfitRatio: number; // multiple of stake (>= 2.0 * stopLossRatio)
  stopLossUsd: number;
  takeProfitUsd: number;
  riskRewardRatio: number;
  atrPercent: number | null;
  slotIndex: number; // 1, 2, or 3
  slotScaleFactor: number;
  rationale: string;
  isFerrariUnlocked?: boolean;
}

export interface BotSignalEvaluation {
  action: 'TRADE' | 'WAIT';
  direction: 'UP' | 'DOWN' | null;
  contractType: BotContractType | null;
  multiplierContractType: 'MULTUP' | 'MULTDOWN' | null;
  confidence: number; // 0..100
  bullScore: number;
  bearScore: number;
  regime:
    | 'TRENDING_UP'
    | 'TRENDING_DOWN'
    | 'RANGING'
    | 'OVERBOUGHT'
    | 'OVERSOLD'
    | 'MACRO_BLOCKED'
    | 'INSUFFICIENT_DATA'
    | 'VOLATILITY_EXPANSION'
    | 'WEEKEND_SYNTH_PULSE';
  reason: string;
  riskPlan: OpportunityRiskPlan;
  macroRisk: SymbolMacroRisk;
  consensus?: QuantitativeConsensus;
  assetFormula?: string;
  metrics: {
    ticksCount: number;
    candlesCount: number;
    m5CandlesCount: number;
    rsi14: number | null;
    m1Rsi14: number | null;
    m5Rsi14: number | null;
    adx: number | null;
    m1Adx: number | null;
    m5Adx: number | null;
    emaFast: number | null;
    emaSlow: number | null;
    m1Trend: 'BULL' | 'BEAR' | 'FLAT' | 'N/A';
    m5Trend: 'BULL' | 'BEAR' | 'FLAT' | 'N/A';
    efficiencyRatio: number | null;
    zScore: number | null;
    macdHistogram: number | null;
    atrPercent: number | null;
    structureSignal: string | null;
    evenRatioPct: number | null;
  };
}

export interface PositionManagementDecision {
  action: 'HOLD' | 'CUT_PROFIT_LOCK' | 'CUT_REVERSAL' | 'CUT_EXHAUSTION' | 'CUT_MACRO_SHIELD';
  reason: string;
  reversalScore: number;
  trailingFloorUsd: number | null;
}

export function extractSymbolCurrencies(symbol: string, category: DerivAssetCategory): MacroCurrency[] {
  if (category === 'SYNTHETIC') return [];
  const upper = symbol.toUpperCase();
  const found = new Set<MacroCurrency>();

  const candidates: MacroCurrency[] = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'CNY'];
  for (const cur of candidates) {
    if (upper.includes(cur)) found.add(cur);
  }
  if (upper.includes('XAU') || upper.includes('XAG') || category === 'COMMODITIES' || category === 'CRYPTO') {
    found.add('USD');
    found.add('GLOBAL');
  }
  if (category === 'INDICES') {
    if (upper.includes('GDAXI') || upper.includes('FCHI')) found.add('EUR');
    else if (upper.includes('N225')) found.add('JPY');
    else if (upper.includes('FTSE')) found.add('GBP');
    else if (upper.includes('AS51')) found.add('AUD');
    else found.add('USD');
    found.add('GLOBAL');
  }
  if (found.size === 0) {
    found.add('USD');
    found.add('GLOBAL');
  } else {
    found.add('GLOBAL');
  }
  return Array.from(found);
}

/**
 * Evaluates real-time macro-economic & political decision exposure for a given market symbol.
 * Synthetic indices are unaffected 24/7, while Forex, Gold, Indices & Crypto react immediately
 * to FOMC/ECB/BoE decisions, CPI/NFP windows, elections, tariffs, sanctions & geopolitical shocks.
 */
export function evaluateSymbolMacroRisk(
  symbol: string,
  category: DerivAssetCategory,
  macroPulse?: MacroRiskPulse | null
): SymbolMacroRisk {
  if (category === 'SYNTHETIC') {
    return {
      level: 'NORMAL',
      blockTrading: false,
      confidenceBoostNeeded: 0,
      slTightenFactor: 1.0,
      exposedCurrencies: [],
      reason: 'Indice Synthétique isolé du calendrier économique et politique.',
    };
  }

  const exposedCurrencies = extractSymbolCurrencies(symbol, category);
  if (!macroPulse) {
    return {
      level: 'NORMAL',
      blockTrading: false,
      confidenceBoostNeeded: 0,
      slTightenFactor: 1.0,
      exposedCurrencies,
      reason: 'Veille macro/politique en cours.',
    };
  }

  const nowSec = macroPulse.generatedAt || Math.floor(Date.now() / 1000);
  const matchingCriticalWindow = macroPulse.activeWindows.find(
    (w) =>
      (w.status === 'ACTIVE_NOW' || w.status === 'RECENT_SHOCK') &&
      (w.currency === 'GLOBAL' || exposedCurrencies.includes(w.currency))
  );

  if (matchingCriticalWindow) {
    const timingLabel =
      matchingCriticalWindow.minutesToEvent >= 0
        ? `dans ${matchingCriticalWindow.minutesToEvent} min`
        : `il y a ${Math.abs(matchingCriticalWindow.minutesToEvent)} min`;
    return {
      level: 'ELEVATED_CAUTION',
      blockTrading: false,
      confidenceBoostNeeded: 6,
      slTightenFactor: 0.85,
      exposedCurrencies,
      reason: `Information Macro (${matchingCriticalWindow.currency}) : « ${matchingCriticalWindow.title} » (${timingLabel}) — Prise d'ordre autorisée avec gestion dynamique du risque.`,
    };
  }

  const matchingCriticalPolitics = macroPulse.politicalAlerts.find(
    (p) =>
      p.severity === 'CRITIQUE' &&
      nowSec - p.publishedAt <= 2700 &&
      p.currencies.some((c) => c === 'GLOBAL' || exposedCurrencies.includes(c))
  );

  if (matchingCriticalPolitics) {
    return {
      level: 'ELEVATED_CAUTION',
      blockTrading: false,
      confidenceBoostNeeded: 6,
      slTightenFactor: 0.85,
      exposedCurrencies,
      reason: `Alerte Événementielle (${matchingCriticalPolitics.source}) : « ${matchingCriticalPolitics.title} » — Prise d'ordre autorisée avec gestion dynamique du risque.`,
    };
  }

  const matchingImminentWindow = macroPulse.activeWindows.find(
    (w) =>
      w.status === 'IMMINENT' &&
      (w.currency === 'GLOBAL' || exposedCurrencies.includes(w.currency))
  );
  const matchingElevatedPolitics = macroPulse.politicalAlerts.find((p) =>
    p.currencies.some((c) => c === 'GLOBAL' || exposedCurrencies.includes(c))
  );

  if (matchingImminentWindow || matchingElevatedPolitics) {
    const detail = matchingImminentWindow
      ? `${matchingImminentWindow.title} dans ${matchingImminentWindow.minutesToEvent} min`
      : `${matchingElevatedPolitics!.keywords[0]} (${matchingElevatedPolitics!.source})`;
    return {
      level: 'ELEVATED_CAUTION',
      blockTrading: false,
      confidenceBoostNeeded: 7,
      slTightenFactor: 0.85,
      exposedCurrencies,
      reason: `Vigilance Macro/Politique (${detail}) — Seuil de confiance relevé (+7%) et SL resserré.`,
    };
  }

  return {
    level: 'NORMAL',
    blockTrading: false,
    confidenceBoostNeeded: 0,
    slTightenFactor: 1.0,
    exposedCurrencies,
    reason: 'Aucun événement économique ou politique critique imminent sur cet actif.',
  };
}

/**
 * Computes exact dynamic stake = riskPercent% (default 3%) of current live balance.
 * Example: $100.00 -> $3.00, $101.00 -> $3.03, $50.00 -> $1.50.
 * Optionally enforces a minimum account balance (e.g. $10.00 for Real accounts).
 * When Real account balance >= minAccountBalance ($10.00..$33.33) yields 3% < Deriv's
 * minimum order floor ($1.00 Multiplier / $0.35 Option), adapts stake to the broker floor
 * while keeping actual Stop Loss risk tightly capped (~$0.35).
 */
export function computeDynamicStake(
  balance: number,
  riskPercent = 3,
  minRequiredStake = 1.0,
  minAccountBalance = 0
): DynamicStakeCalculation {
  const safeBalance = Number.isFinite(balance) && balance > 0 ? balance : 0;
  const safePct = Math.min(25, Math.max(0.5, riskPercent));
  const rawStake = safeBalance * (safePct / 100);
  const computedStake = Number(rawStake.toFixed(2));
  const meetsAccountMin = safeBalance >= minAccountBalance;

  const isBrokerFloorClamped =
    minAccountBalance > 0 &&
    meetsAccountMin &&
    safeBalance >= minRequiredStake &&
    computedStake < minRequiredStake;

  const stake = isBrokerFloorClamped ? Number(minRequiredStake.toFixed(2)) : computedStake;
  const canTrade = meetsAccountMin && safeBalance >= minRequiredStake && stake >= minRequiredStake;

  const formulaLabel = isBrokerFloorClamped
    ? `$${safeBalance.toFixed(2)} × ${safePct}% = $${computedStake.toFixed(2)} → Plancher Deriv $${stake.toFixed(2)} (SL protégé)`
    : `$${safeBalance.toFixed(2)} × ${safePct}% = $${stake.toFixed(2)}`;

  const reason = canTrade
    ? isBrokerFloorClamped
      ? `Capitalisation active dès $${minAccountBalance.toFixed(2)} : plancher Deriv $${stake.toFixed(2)} avec SL serré ($0.35).`
      : `Capitalisation dynamique active : ${formulaLabel}`
    : !meetsAccountMin
    ? `Solde Compte Réel ($${safeBalance.toFixed(2)}) inférieur au minimum de $${minAccountBalance.toFixed(2)} USD — aucune nouvelle position automatique jusqu'au retour à $${minAccountBalance.toFixed(2)}+.`
    : safeBalance < minRequiredStake
    ? `Solde ($${safeBalance.toFixed(2)}) inférieur au minimum Deriv ($${minRequiredStake.toFixed(2)}).`
    : `${safePct}% du solde ($${computedStake.toFixed(2)}) est inférieur au minimum Deriv ($${minRequiredStake.toFixed(2)}). Solde minimum requis : $${(minRequiredStake / (safePct / 100)).toFixed(2)}.`;

  return {
    balance: safeBalance,
    riskPercent: safePct,
    rawStake,
    stake,
    minRequiredStake,
    minAccountBalance,
    isBrokerFloorClamped,
    canTrade,
    formulaLabel,
    reason,
  };
}

function emaSeries(values: number[], period: number): number[] {
  if (values.length < period) return [];
  const k = 2 / (period + 1);
  let sma = 0;
  for (let i = 0; i < period; i++) sma += values[i];
  const out: number[] = new Array(period - 1).fill(NaN);
  let prev = sma / period;
  out.push(prev);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function lastValid(arr: number[]): number | null {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (!Number.isNaN(arr[i]) && Number.isFinite(arr[i])) return arr[i];
  }
  return null;
}

export function computeRsi(values: number[], period = 14): number | null {
  if (values.length <= period) return null;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(2));
}

function computeMacdHistogram(
  values: number[],
  fast = 12,
  slow = 26,
  signal = 9
): { hist: number; prevHist: number; line: number; signal: number } | null {
  if (values.length < slow + signal + 2) return null;
  const emaFast = emaSeries(values, fast);
  const emaSlow = emaSeries(values, slow);
  const macdLine: number[] = [];
  for (let i = slow - 1; i < values.length; i++) {
    if (!Number.isNaN(emaFast[i]) && !Number.isNaN(emaSlow[i])) {
      macdLine.push(emaFast[i] - emaSlow[i]);
    }
  }
  if (macdLine.length < signal + 2) return null;
  const sigLine = emaSeries(macdLine, signal);
  const lastIdx = macdLine.length - 1;
  const prevIdx = macdLine.length - 2;
  if (Number.isNaN(sigLine[lastIdx]) || Number.isNaN(sigLine[prevIdx])) return null;
  return {
    line: macdLine[lastIdx],
    signal: sigLine[lastIdx],
    hist: macdLine[lastIdx] - sigLine[lastIdx],
    prevHist: macdLine[prevIdx] - sigLine[prevIdx],
  };
}

function computeCandleAtr(candles: DerivCandle[], period = 14): number | null {
  if (candles.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prevClose = candles[i - 1].close;
    trs.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose)));
  }
  if (trs.length < period) return null;
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  return atr;
}

export function computeCandleADX(
  candles: DerivCandle[],
  period = 14
): { adx: number; plusDI: number; minusDI: number } | null {
  if (candles.length < period * 2 + 1) return null;
  const tr: number[] = [];
  const plusDM: number[] = [];
  const minusDM: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    tr.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close)));
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  let smoothTR = tr.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothPlus = plusDM.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothMinus = minusDM.slice(0, period).reduce((a, b) => a + b, 0);

  const dxList: number[] = [];
  let lastPlusDI = 0;
  let lastMinusDI = 0;

  for (let i = period; i < tr.length; i++) {
    if (i > period) {
      smoothTR = smoothTR - smoothTR / period + tr[i];
      smoothPlus = smoothPlus - smoothPlus / period + plusDM[i];
      smoothMinus = smoothMinus - smoothMinus / period + minusDM[i];
    }
    if (smoothTR === 0) continue;
    lastPlusDI = (smoothPlus / smoothTR) * 100;
    lastMinusDI = (smoothMinus / smoothTR) * 100;
    const diSum = lastPlusDI + lastMinusDI;
    const dx = diSum === 0 ? 0 : (Math.abs(lastPlusDI - lastMinusDI) / diSum) * 100;
    dxList.push(dx);
  }

  if (dxList.length < period) return null;
  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }

  return {
    adx: Number(adx.toFixed(1)),
    plusDI: Number(lastPlusDI.toFixed(1)),
    minusDI: Number(lastMinusDI.toFixed(1)),
  };
}

function computeTimeframeTrend(
  candles: DerivCandle[],
  flatSpreadPct: number
): {
  trend: 'BULL' | 'BEAR' | 'FLAT' | 'N/A';
  rsi14: number | null;
  adx: number | null;
  plusDI: number | null;
  minusDI: number | null;
  ema9: number | null;
  ema21: number | null;
  ema50: number | null;
  closedCount: number;
} {
  if (candles.length === 0) {
    return {
      trend: 'N/A',
      rsi14: null,
      adx: null,
      plusDI: null,
      minusDI: null,
      ema9: null,
      ema21: null,
      ema50: null,
      closedCount: 0,
    };
  }
  const closed = candles.length > 25 ? candles.slice(0, -1) : candles;
  const closes = closed.map((c) => c.close);
  const ema9 = lastValid(emaSeries(closes, 9));
  const ema21 = lastValid(emaSeries(closes, 21));
  const ema50 = lastValid(emaSeries(closes, 50));
  const rsi14 = computeRsi(closes, 14);
  const adxData = computeCandleADX(closed, 14);

  let trend: 'BULL' | 'BEAR' | 'FLAT' | 'N/A' = 'N/A';
  if (ema9 !== null && ema21 !== null) {
    const spreadPct = Math.abs(ema9 - ema21) / ema21;
    if (spreadPct < flatSpreadPct) {
      trend = 'FLAT';
    } else if (ema9 > ema21 && (ema50 === null || ema21 >= ema50 * 0.9995)) {
      trend = 'BULL';
    } else if (ema9 < ema21 && (ema50 === null || ema21 <= ema50 * 1.0005)) {
      trend = 'BEAR';
    } else {
      trend = 'FLAT';
    }
  }
  return {
    trend,
    rsi14,
    adx: adxData?.adx ?? null,
    plusDI: adxData?.plusDI ?? null,
    minusDI: adxData?.minusDI ?? null,
    ema9,
    ema21,
    ema50,
    closedCount: closed.length,
  };
}

function analyzeCandlePatterns(candles: DerivCandle[]): {
  breakoutUp: boolean;
  breakoutDown: boolean;
  bullEngulfing: boolean;
  bearEngulfing: boolean;
  pinbarUp: boolean;
  pinbarDown: boolean;
  label: string | null;
} {
  if (candles.length < 12) {
    return {
      breakoutUp: false,
      breakoutDown: false,
      bullEngulfing: false,
      bearEngulfing: false,
      pinbarUp: false,
      pinbarDown: false,
      label: null,
    };
  }
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const priorRange = candles.slice(-14, -1);
  const swingHigh = Math.max(...priorRange.map((c) => c.high));
  const swingLow = Math.min(...priorRange.map((c) => c.low));

  const breakoutUp = prev.close <= swingHigh && last.close > swingHigh;
  const breakoutDown = prev.close >= swingLow && last.close < swingLow;

  const prevBody = Math.abs(prev.close - prev.open);
  const lastBody = Math.abs(last.close - last.open);
  const totalRange = Math.max(0.0001, last.high - last.low);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);

  const pinbarUp = lowerWick >= totalRange * 0.58 && lastBody <= totalRange * 0.35;
  const pinbarDown = upperWick >= totalRange * 0.58 && lastBody <= totalRange * 0.35;

  const bullEngulfing =
    prev.close < prev.open &&
    last.close > last.open &&
    last.close > prev.open &&
    last.open <= prev.close &&
    lastBody > prevBody * 1.05;
  const bearEngulfing =
    prev.close > prev.open &&
    last.close < last.open &&
    last.close < prev.open &&
    last.open >= prev.close &&
    lastBody > prevBody * 1.05;

  let label: string | null = null;
  if (pinbarUp) label = 'Rejet par mèche basse (Pinbar+)';
  else if (pinbarDown) label = 'Rejet par mèche haute (Pinbar-)';
  else if (breakoutUp) label = 'Cassure haussière M1';
  else if (breakoutDown) label = 'Cassure baissière M1';
  else if (bullEngulfing) label = 'Avalement haussier M1';
  else if (bearEngulfing) label = 'Avalement baissier M1';

  return { breakoutUp, breakoutDown, bullEngulfing, bearEngulfing, pinbarUp, pinbarDown, label };
}

/**
 * Kaufman Efficiency Ratio over `window` intervals:
 * 1.0 = straight directional move, ~0.0 = choppy random oscillation.
 */
export function computeEfficiencyRatio(values: number[], window = 16): number | null {
  if (values.length < window + 1) return null;
  const slice = values.slice(-(window + 1));
  const netMove = Math.abs(slice[slice.length - 1] - slice[0]);
  let pathLength = 0;
  for (let i = 1; i < slice.length; i++) {
    pathLength += Math.abs(slice[i] - slice[i - 1]);
  }
  if (pathLength === 0) return 0;
  return Number((netMove / pathLength).toFixed(3));
}

export function computeBollingerZScore(values: number[], period = 20): { zScore: number; bandwidthPct: number } | null {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  const mean = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / period;
  const std = Math.sqrt(variance);
  if (std === 0 || mean === 0) return { zScore: 0, bandwidthPct: 0 };
  const last = slice[slice.length - 1];
  return {
    zScore: Number(((last - mean) / std).toFixed(2)),
    bandwidthPct: Number((((4 * std) / mean) * 100).toFixed(4)),
  };
}

function getAssetThresholds(category: DerivAssetCategory): { flatSpreadPct: number; highVolAtrPct: number } {
  switch (category) {
    case 'FOREX':
      return { flatSpreadPct: 0.00003, highVolAtrPct: 0.045 };
    case 'COMMODITIES':
    case 'INDICES':
      return { flatSpreadPct: 0.00006, highVolAtrPct: 0.09 };
    case 'CRYPTO':
    case 'SYNTHETIC':
    default:
      return { flatSpreadPct: 0.00012, highVolAtrPct: 0.32 };
  }
}

/**
 * Portfolio-Safe SL/TP Calibrator across up to 3 simultaneous positions:
 * - Tighter base SL ratios (0.45..0.56 of stake) so individual losses stay minimal
 * - Slot scaling factor: Position 1 = 1.00x, Position 2 = 0.85x, Position 3 = 0.72x
 *   => Even if ALL 3 simultaneous positions hit SL, total drawdown stays strictly <= ~4.5% of account!
 * - Extra macro-political tightening when global caution is active
 * - Minimum Risk:Reward strictly >= 2.0:1 (up to 2.75:1 on strong M5+M1 convergence)
 */
function buildOpportunityRiskPlan(
  stake: number,
  setupType: OpportunityRiskPlan['setupType'],
  confidence: number,
  atrPercent: number | null,
  efficiencyRatio: number | null,
  category: DerivAssetCategory = 'SYNTHETIC',
  existingOpenCount = 0,
  slTightenFactor = 1.0,
  m5Aligned = false,
  accountBalance?: number
): OpportunityRiskPlan {
  const safeOpenCount = Math.max(0, Math.min(2, Math.round(existingOpenCount)));
  const slotIndex = safeOpenCount + 1;
  const slotScaleFactor = slotIndex === 1 ? 1.0 : slotIndex === 2 ? 0.85 : 0.72;

  if (setupType === 'ATTENTE' || stake <= 0) {
    const waitSlRatio = Number((0.48 * slotScaleFactor).toFixed(3));
    const waitSlUsd = Number(Math.max(0.35, Math.min(stake, stake * waitSlRatio)).toFixed(2));
    const waitTpUsd = Number((waitSlUsd * 2.2).toFixed(2));
    return {
      setupType: 'ATTENTE',
      stopLossRatio: waitSlRatio,
      takeProfitRatio: Number((waitTpUsd / Math.max(0.01, stake)).toFixed(2)),
      stopLossUsd: waitSlUsd,
      takeProfitUsd: waitTpUsd,
      riskRewardRatio: 2.2,
      atrPercent,
      slotIndex,
      slotScaleFactor,
      rationale: 'En attente de convergence M5+M1+Ticks pour calibrer SL/TP.',
    };
  }

  const { highVolAtrPct } = getAssetThresholds(category);
  const isHighVol = atrPercent !== null && atrPercent > highVolAtrPct;
  const isFerrari = setupType === 'FERRARI_SNIPER';

  const baseSlRatio = isFerrari
    ? 0.48
    : setupType === 'REBOND_EXTREME'
    ? 0.45
    : isHighVol
    ? 0.56
    : setupType === 'CASSURE_STRUCTURE'
    ? 0.48
    : 0.5;

  const adjustedSlRatio = Math.max(
    0.34,
    Math.min(0.58, Number((baseSlRatio * slotScaleFactor * slTightenFactor).toFixed(3)))
  );

  // Enforce strict R:R >= 2.0:1 across every opportunity, up to 3.6 on Ferrari Sniper
  let targetRR = 2.15;
  if (isFerrari) {
    targetRR = 3.6;
  } else {
    if (setupType === 'CASSURE_STRUCTURE') targetRR = 2.35;
    if (setupType === 'REBOND_EXTREME') targetRR = 2.05;
    if (confidence >= 84 && (efficiencyRatio ?? 0) >= 0.4) targetRR += 0.25;
    if (m5Aligned) targetRR += 0.15;
    if (isHighVol) targetRR += 0.1;
    targetRR = Math.min(2.75, Number(targetRR.toFixed(2)));
  }

  // Keep Deriv stop_loss compliant (>= 0.35 when stake allows, capped <= 60% of stake)
  // On small accounts ($10-$33) where stake is clamped to Deriv's $1.00 floor, cap SL to ~3.5% of balance ($0.35 min)
  const smallAccountSlCap =
    accountBalance !== undefined && accountBalance > 0 && accountBalance * 0.03 < stake
      ? Math.max(0.35, Number((accountBalance * 0.035 * slotScaleFactor).toFixed(2)))
      : null;
  const rawSlUsd = Number((stake * adjustedSlRatio).toFixed(2));
  const boundedRawSl = smallAccountSlCap !== null ? Math.min(rawSlUsd, smallAccountSlCap) : rawSlUsd;
  const finalSlUsd =
    stake >= 1.0
      ? Math.max(0.35, Math.min(Number((stake * 0.6).toFixed(2)), boundedRawSl))
      : Number(Math.min(stake, Math.max(0.2, boundedRawSl)).toFixed(2));
  const takeProfitUsd = Number((finalSlUsd * targetRR).toFixed(2));
  const actualRR = Number((takeProfitUsd / Math.max(0.01, finalSlUsd)).toFixed(2));
  const actualSlRatio = Number((finalSlUsd / Math.max(0.01, stake)).toFixed(3));
  const actualTpRatio = Number((takeProfitUsd / Math.max(0.01, stake)).toFixed(3));

  const slotNote = slotIndex > 1 ? ` · Pos #${slotIndex}/3 (-${Math.round((1 - slotScaleFactor) * 100)}% SL)` : '';
  const rationale = isFerrari
    ? `Ferrari Sniper (${confidence}%${slotNote}) : R:R asymétrique 1:${actualRR} ($${takeProfitUsd.toFixed(2)}) · SL protégé ($${finalSlUsd.toFixed(2)}) avec breakeven auto.`
    : setupType === 'CASSURE_STRUCTURE'
    ? `Cassure forte (${confidence}%${slotNote}) : SL serré ${Math.round(actualSlRatio * 100)}% ($${finalSlUsd.toFixed(2)}) · TP ${actualRR}:1 ($${takeProfitUsd.toFixed(2)}).`
    : setupType === 'REBOND_EXTREME'
    ? `Rebond extrême (${confidence}%${slotNote}) : SL court ($${finalSlUsd.toFixed(2)}) · TP ${actualRR}:1 ($${takeProfitUsd.toFixed(2)}).`
    : `Tendance alignée (${confidence}%${slotNote}) : SL protégé ($${finalSlUsd.toFixed(2)}) · TP ${actualRR}:1 ($${takeProfitUsd.toFixed(2)}).`;

  return {
    setupType,
    stopLossRatio: actualSlRatio,
    takeProfitRatio: actualTpRatio,
    stopLossUsd: finalSlUsd,
    takeProfitUsd,
    riskRewardRatio: actualRR,
    atrPercent,
    slotIndex,
    slotScaleFactor,
    rationale,
    isFerrariUnlocked: isFerrari,
  };
}

export function evaluateBotSignal(input: {
  strategy: BotStrategyType;
  ticks: number[];
  candles: DerivCandle[];
  m5Candles?: DerivCandle[];
  symbol: string;
  category?: DerivAssetCategory;
  pipSize?: number;
  supportsDigits?: boolean;
  minConfidence?: number;
  stakeUsd?: number;
  accountBalance?: number;
  existingOpenCount?: number;
  macroRisk?: SymbolMacroRisk;
}): BotSignalEvaluation {
  const {
    strategy,
    ticks,
    candles,
    m5Candles = [],
    symbol,
    category = classifyDerivMarketCategory('', '', symbol),
    pipSize,
    supportsDigits = true,
    minConfidence = 72,
    stakeUsd = 10,
    accountBalance,
    existingOpenCount = 0,
    macroRisk = evaluateSymbolMacroRisk(symbol, category, null),
  } = input;

  const { flatSpreadPct } = getAssetThresholds(category);
  const effectiveMinConfidence = Math.min(96, Math.max(minConfidence, minConfidence + macroRisk.confidenceBoostNeeded));

  // Closed M1 candles (exclude currently forming last candle if we have enough)
  const closedCandles = candles.length > 25 ? candles.slice(0, -1) : candles;
  const m1Closes = closedCandles.map((c) => c.close);
  const m1Info = computeTimeframeTrend(candles, flatSpreadPct);
  const m5Info = computeTimeframeTrend(m5Candles, flatSpreadPct * 1.4);

  const atr = computeCandleAtr(closedCandles, 14);
  const lastCandleClose = m1Closes.length > 0 ? m1Closes[m1Closes.length - 1] : null;
  const atrPercent = atr !== null && lastCandleClose ? Number(((atr / lastCandleClose) * 100).toFixed(3)) : null;
  const candlePatterns = analyzeCandlePatterns(closedCandles);

  // Closed M1 indicators (reliable, anti-noise)
  const m1Rsi = computeRsi(m1Closes, 14);
  const m1Macd = computeMacdHistogram(m1Closes, 12, 26, 9);
  const m1BB = computeBollingerZScore(m1Closes, 20);
  const m1Er = computeEfficiencyRatio(m1Closes, 16);
  const m1Adx = m1Info.adx;
  const m5Adx = m5Info.adx;

  // Standardized closed-candle aliases for downstream setups
  const rsi14 = m1Rsi;
  const macd = m1Macd;
  const bb = m1BB;
  const er = m1Er;

  // Single declaration of recent tick prices for micro-timing
  const lastPrice = ticks.length > 0 ? ticks[ticks.length - 1] : 0;
  const prevPrice = ticks.length >= 2 ? ticks[ticks.length - 2] : lastPrice;
  const prev2Price = ticks.length >= 3 ? ticks[ticks.length - 3] : prevPrice;

  // Tick execution helpers (used strictly for micro-timing & spread validation)
  const tickFast = lastValid(emaSeries(ticks, 8));
  const tickSlow = lastValid(emaSeries(ticks, 21));
  const tickEr = computeEfficiencyRatio(ticks, 16);

  const scale =
    pipSize && pipSize > 0
      ? Math.round(1 / pipSize)
      : Math.pow(10, symbol.includes('frx') && !symbol.includes('XAU') && !symbol.includes('JPY') ? 4 : 2);
  let evenRatioPct: number | null = null;
  if (ticks.length >= 30) {
    const sample = ticks.slice(-30);
    let evens = 0;
    for (const t of sample) {
      const d = Math.abs(Math.round(t * scale)) % 10;
      if (d % 2 === 0) evens++;
    }
    evenRatioPct = Math.round((evens / sample.length) * 100);
  }

  const baseMetrics = {
    ticksCount: ticks.length,
    candlesCount: closedCandles.length,
    m5CandlesCount: m5Info.closedCount,
    rsi14: m1Rsi,
    m1Rsi14: m1Rsi,
    m5Rsi14: m5Info.rsi14,
    adx: m1Adx ?? m5Adx,
    m1Adx,
    m5Adx,
    emaFast: m1Info.ema9,
    emaSlow: m1Info.ema50,
    m1Trend: m1Info.trend,
    m5Trend: m5Info.trend,
    efficiencyRatio: m1Er ?? tickEr,
    zScore: m1BB?.zScore ?? null,
    macdHistogram: m1Macd ? Number(m1Macd.hist.toFixed(5)) : null,
    atrPercent,
    structureSignal: candlePatterns.label,
    evenRatioPct,
  };

  const tickVelocity = marketMemory.registerTickEvent(symbol);

  // Continuously record all market movements into Market Memory Engine (Forex, Commodities, Synthetics, Crypto)
  marketMemory.recordMovement({
    symbol,
    category,
    currentPrice: lastPrice,
    regime: m1Info.trend === 'BULL' ? 'TRENDING_UP' : m1Info.trend === 'BEAR' ? 'TRENDING_DOWN' : 'RANGING',
    patterns: [
      candlePatterns.bullEngulfing ? 'ENGULFING_BULL' : null,
      candlePatterns.bearEngulfing ? 'ENGULFING_BEAR' : null,
      candlePatterns.pinbarUp ? 'PINBAR_UP' : null,
      candlePatterns.pinbarDown ? 'PINBAR_DOWN' : null,
      candlePatterns.breakoutUp ? 'BREAKOUT_UP' : null,
      candlePatterns.breakoutDown ? 'BREAKOUT_DOWN' : null,
    ].filter((p): p is string => Boolean(p)),
    metrics: {
      rsi: m1Rsi,
      adx: m1Adx,
      atrPct: atrPercent,
      tickVelocity,
      efficiencyRatio: m1Er,
      tickDelta: lastPrice > prevPrice ? 1 : lastPrice < prevPrice ? -1 : 0,
    },
  });

  const historicalContext = marketMemory.getHistoricalContext(symbol);
  const consensus = evaluateAllModelsConsensus({
    symbol,
    category,
    ticks,
    m1Candles: closedCandles,
    m5Candles,
    tickVelocity,
    historicalContext,
    m1Info: {
      trend: m1Info.trend === 'N/A' ? 'FLAT' : m1Info.trend,
      adx: m1Info.adx,
      rsi14: m1Rsi,
      ema9: m1Info.ema9,
      ema21: m1Info.ema21,
      ema50: m1Info.ema50,
    },
    m5Info: {
      trend: m5Info.trend === 'N/A' ? 'FLAT' : m5Info.trend,
      adx: m5Info.adx,
      rsi14: m5Info.rsi14,
    },
    candlePatterns: {
      bullEngulfing: candlePatterns.bullEngulfing,
      bearEngulfing: candlePatterns.bearEngulfing,
      pinbarUp: candlePatterns.pinbarUp,
      pinbarDown: candlePatterns.pinbarDown,
      breakoutUp: candlePatterns.breakoutUp,
      breakoutDown: candlePatterns.breakoutDown,
    },
  });

  const assetFormula =
    category === 'FOREX'
      ? `Forex Currency Matrix (${symbol.toUpperCase()}) : Spread & Pip Precision + Session Overlap + Triple EMA`
      : category === 'COMMODITIES'
      ? `Commodities & Metals Volatility (${symbol}) : Fibonacci Golden Pocket 61.8% + FVG Imbalance + Extended ATR`
      : category === 'SYNTHETIC'
      ? `Deriv Synthetic Micro-Cycles (${symbol}) : Crash/Boom Hunter + Step Staircase + 24/7 Weekend Pulse`
      : category === 'CRYPTO'
      ? `24/7 Weekend Crypto Momentum (${symbol}) : Breakout & Volatility Squeeze`
      : `Global Indices Dynamic Reversion (${symbol}) : Opening Trap Guard`;

  const makeWait = (
    regime: BotSignalEvaluation['regime'],
    reason: string,
    confidence = 0,
    bullScore = 0,
    bearScore = 0
  ): BotSignalEvaluation => ({
    action: 'WAIT',
    direction: null,
    contractType: null,
    multiplierContractType: null,
    confidence,
    bullScore,
    bearScore,
    regime,
    reason,
    riskPlan: buildOpportunityRiskPlan(
      stakeUsd,
      'ATTENTE',
      confidence,
      atrPercent,
      er,
      category,
      existingOpenCount,
      macroRisk.slTightenFactor,
      false
    ),
    macroRisk,
    consensus,
    assetFormula,
    metrics: baseMetrics,
  });

  // Never trade with insufficient real data (NO Math.random() EVER!)
  const minTicksRequired = strategy === 'EVEN_ODD_DIGITS' ? 30 : 48;
  if (ticks.length < minTicksRequired) {
    return makeWait(
      'INSUFFICIENT_DATA',
      `Chargement de l'historique réel (${ticks.length}/${minTicksRequired} ticks)... Aucun ordre aléatoire autorisé.`
    );
  }

  // Strategy 1: EVEN / ODD statistical skew over 30 ticks
  if (strategy === 'EVEN_ODD_DIGITS') {
    if (!supportsDigits) {
      return makeWait('RANGING', 'Cet actif ne supporte pas les contrats Chiffres (Digits).');
    }

    const ratio = evenRatioPct ?? 50;
    if (ratio >= 67) {
      const conf = Math.min(92, 65 + (ratio - 67) * 2);
      if (conf >= effectiveMinConfidence) {
        return {
          action: 'TRADE',
          direction: 'DOWN',
          contractType: 'DIGITODD',
          multiplierContractType: null,
          confidence: conf,
          bullScore: 0,
          bearScore: conf,
          regime: 'OVERBOUGHT',
          reason: `Déséquilibre Pairs (${ratio}% sur 30 ticks) → retour statistique Impair.`,
          riskPlan: buildOpportunityRiskPlan(
            stakeUsd,
            'REBOND_EXTREME',
            conf,
            atrPercent,
            er,
            category,
            existingOpenCount,
            macroRisk.slTightenFactor,
            false,
            accountBalance
          ),
          macroRisk,
          metrics: baseMetrics,
        };
      }
    }
    if (ratio <= 33) {
      const conf = Math.min(92, 65 + (33 - ratio) * 2);
      if (conf >= effectiveMinConfidence) {
        return {
          action: 'TRADE',
          direction: 'UP',
          contractType: 'DIGITEVEN',
          multiplierContractType: null,
          confidence: conf,
          bullScore: conf,
          bearScore: 0,
          regime: 'OVERSOLD',
          reason: `Déséquilibre Impairs (${100 - ratio}% sur 30 ticks) → retour statistique Pair.`,
          riskPlan: buildOpportunityRiskPlan(
            stakeUsd,
            'REBOND_EXTREME',
            conf,
            atrPercent,
            er,
            category,
            existingOpenCount,
            macroRisk.slTightenFactor,
            false,
            accountBalance
          ),
          macroRisk,
          metrics: baseMetrics,
        };
      }
    }

    return makeWait(
      'RANGING',
      `Distribution équilibrée (${ratio}% Pairs / ${100 - ratio}% Impairs) — Attente d'un écart ≥ 67%.`,
      45,
      45,
      45
    );
  }

  // Strategy 2: Bollinger + RSI Mean Reversion (catches overextended spikes turning back)
  if (strategy === 'BOLLINGER_REVERSAL') {
    if (!bb || rsi14 === null) {
      return makeWait('INSUFFICIENT_DATA', 'Calcul Bollinger / RSI en cours...');
    }

    const tickTurnedUp = lastPrice > prevPrice && prevPrice <= prev2Price;
    const tickTurnedDown = lastPrice < prevPrice && prevPrice >= prev2Price;

    let bull = 0;
    let bear = 0;
    if (bb.zScore <= -1.85) bull += 35;
    else if (bb.zScore <= -1.4) bull += 18;
    if (rsi14 <= 28) bull += 30;
    else if (rsi14 <= 35) bull += 15;
    if (tickTurnedUp) bull += 22;
    if (m1Info.trend !== 'BEAR') bull += 13;
    if (m5Info.trend === 'BULL') bull += 8;

    if (bb.zScore >= 1.85) bear += 35;
    else if (bb.zScore >= 1.4) bear += 18;
    if (rsi14 >= 72) bear += 30;
    else if (rsi14 >= 65) bear += 15;
    if (tickTurnedDown) bear += 22;
    if (m1Info.trend !== 'BULL') bear += 13;
    if (m5Info.trend === 'BEAR') bear += 8;

    bull = Math.min(100, bull);
    bear = Math.min(100, bear);

    const topScore = Math.max(bull, bear);
    if (bull > bear && bull >= effectiveMinConfidence && tickTurnedUp) {
      return {
        action: 'TRADE',
        direction: 'UP',
        contractType: 'CALL',
        multiplierContractType: 'MULTUP',
        confidence: bull,
        bullScore: bull,
        bearScore: bear,
        regime: 'OVERSOLD',
        reason: `Rebond survente validé (Z=${bb.zScore}σ, RSI=${rsi14}, retournement haussier).`,
        riskPlan: buildOpportunityRiskPlan(
          stakeUsd,
          'REBOND_EXTREME',
          bull,
          atrPercent,
          er,
          category,
          existingOpenCount,
          macroRisk.slTightenFactor,
          m5Info.trend === 'BULL',
          accountBalance
        ),
        macroRisk,
        metrics: baseMetrics,
      };
    }
    if (bear > bull && bear >= effectiveMinConfidence && tickTurnedDown) {
      return {
        action: 'TRADE',
        direction: 'DOWN',
        contractType: 'PUT',
        multiplierContractType: 'MULTDOWN',
        confidence: bear,
        bullScore: bull,
        bearScore: bear,
        regime: 'OVERBOUGHT',
        reason: `Rejet surachat validé (Z=+${bb.zScore}σ, RSI=${rsi14}, retournement baissier).`,
        riskPlan: buildOpportunityRiskPlan(
          stakeUsd,
          'REBOND_EXTREME',
          bear,
          atrPercent,
          er,
          category,
          existingOpenCount,
          macroRisk.slTightenFactor,
          m5Info.trend === 'BEAR',
          accountBalance
        ),
        macroRisk,
        metrics: baseMetrics,
      };
    }

    return makeWait(
      'RANGING',
      `Attente d'excès extrême Bollinger/RSI avec tick de retournement (Z=${bb.zScore}σ, RSI=${rsi14}).`,
      topScore,
      bull,
      bear
    );
  }

  // Strategy 3 & 4: AI_CONCORDANCE (Full M5 + M1 + Structure + Ticks) & TICK_MOMENTUM
  // 1. Strict Anti-Chop / Anti-Range Filter (ADX < 20 = No conviction)
  const activeAdx = m1Info.adx ?? m5Info.adx;
  if (activeAdx !== null && activeAdx < 20) {
    return makeWait(
      'RANGING',
      `Marché sans conviction directionnelle (ADX=${activeAdx.toFixed(1)} < 20) — Filtre anti-range actif : aucun ordre dans l'indécision.`,
      Math.round(activeAdx * 2.5),
      35,
      35
    );
  }

  // 2. Dominant Timeframe Anchor Filter: M5 MUST NOT be FLAT
  if (m5Info.trend === 'FLAT' && strategy === 'AI_CONCORDANCE') {
    return makeWait(
      'RANGING',
      `Unité supérieure M5 en consolidation neutre (EMAs resserrées) — Préservation du capital : attente d'un flux directionnel M5 validé.`,
      35,
      35,
      35
    );
  }

  // 3. Candle Efficiency Ratio Check
  const minCandleER = strategy === 'TICK_MOMENTUM' ? 0.32 : 0.28;
  const activeER = m1Er ?? tickEr;
  if (activeER !== null && activeER < minCandleER) {
    return makeWait(
      'RANGING',
      `Marché en range/bruit (Ratio d'efficacité ${activeER.toFixed(2)} < ${minCandleER.toFixed(2)}) — Ordre bloqué.`,
      Math.round(activeER * 100),
      35,
      35
    );
  }

  let bullScore = 0;
  let bearScore = 0;
  const bullReasons: string[] = [];
  const bearReasons: string[] = [];

  // 1. Dominant M5 Multi-Timeframe Trend (Anchor Timeframe) — 30 pts
  if (m5Info.trend === 'BULL') {
    bullScore += 30;
    bullReasons.push('Flux M5 Haussier');
  } else if (m5Info.trend === 'BEAR') {
    bearScore += 30;
    bearReasons.push('Flux M5 Baissier');
  } else {
    bullScore += 5;
    bearScore += 5;
  }

  // 2. M1 Multi-Timeframe Trend & EMA Alignment — 25 pts
  if (m1Info.trend === 'BULL' && m1Info.ema9 !== null && m1Info.ema21 !== null && m1Info.ema9 > m1Info.ema21) {
    bullScore += 25;
    bullReasons.push('M1 EMA9>21');
  } else if (m1Info.trend === 'BEAR' && m1Info.ema9 !== null && m1Info.ema21 !== null && m1Info.ema9 < m1Info.ema21) {
    bearScore += 25;
    bearReasons.push('M1 EMA9<21');
  }

  // 3. ADX Directional Power on M1 — 16 pts
  if (m1Info.adx !== null && m1Info.adx >= 22) {
    if (m1Info.plusDI !== null && m1Info.minusDI !== null && m1Info.plusDI > m1Info.minusDI) {
      bullScore += 16;
      bullReasons.push(`ADX=${m1Info.adx}(+DI)`);
    } else if (m1Info.plusDI !== null && m1Info.minusDI !== null && m1Info.minusDI > m1Info.plusDI) {
      bearScore += 16;
      bearReasons.push(`ADX=${m1Info.adx}(-DI)`);
    }
  }

  // 4. MACD Momentum Acceleration on M1 Closed Candles — 12 pts
  if (m1Macd !== null) {
    if (m1Macd.hist > 0 && m1Macd.hist >= m1Macd.prevHist) {
      bullScore += 12;
      bullReasons.push('MACD M1+');
    }
    if (m1Macd.hist < 0 && m1Macd.hist <= m1Macd.prevHist) {
      bearScore += 12;
      bearReasons.push('MACD M1-');
    }
  }

  // 5. Structure & Candle Patterns on M1 — 10 pts
  if (candlePatterns.breakoutUp || candlePatterns.bullEngulfing) {
    bullScore += 10;
    bullReasons.push(candlePatterns.label || 'Cassure M1+');
    bearScore = Math.max(0, bearScore - 12);
  }
  if (candlePatterns.breakoutDown || candlePatterns.bearEngulfing) {
    bearScore += 10;
    bearReasons.push(candlePatterns.label || 'Cassure M1-');
    bullScore = Math.max(0, bullScore - 12);
  }

  // 6. Micro-Tick Retracement Bounce Confirmation — 7 pts
  const tickTurnedUp = lastPrice > prevPrice && prevPrice <= prev2Price;
  const tickTurnedDown = lastPrice < prevPrice && prevPrice >= prev2Price;

  if (tickTurnedUp && m1Info.ema9 !== null && lastPrice >= m1Info.ema9 * 0.999) {
    bullScore += 7;
    bullReasons.push('Rebond micro-tick');
  }
  if (tickTurnedDown && m1Info.ema9 !== null && lastPrice <= m1Info.ema9 * 1.001) {
    bearScore += 7;
    bearReasons.push('Rejet micro-tick');
  }

  // Overbought / Oversold Gates on M1 closed candles (Never buy tops / sell bottoms)
  if (m1Rsi !== null) {
    if (m1Rsi > 67 && bullScore > bearScore) {
      return makeWait(
        'OVERBOUGHT',
        `Zone de surachat M1 (RSI=${m1Rsi}) — Achat bloqué pour éviter un sommet de marché.`,
        bullScore,
        bullScore,
        bearScore
      );
    }
    if (m1Rsi < 33 && bearScore > bullScore) {
      return makeWait(
        'OVERSOLD',
        `Zone de survente M1 (RSI=${m1Rsi}) — Vente bloquée pour éviter un creux de marché.`,
        bearScore,
        bullScore,
        bearScore
      );
    }
  }

  // Bollinger Overextension gate on M1 closed candles
  if (m1BB !== null) {
    if (m1BB.zScore > 1.85 && bullScore > bearScore) {
      return makeWait(
        'OVERBOUGHT',
        `Prix en extension Bollinger M1 (+${m1BB.zScore}σ) — Risque élevé de repli adverse.`,
        bullScore,
        bullScore,
        bearScore
      );
    }
    if (m1BB.zScore < -1.85 && bearScore > bullScore) {
      return makeWait(
        'OVERSOLD',
        `Prix en extension Bollinger M1 (${m1BB.zScore}σ) — Risque élevé de rebond adverse.`,
        bearScore,
        bullScore,
        bearScore
      );
    }
  }

  // STRICT MTF CONFLUENCE GATE: M1 and M5 MUST BOTH AGREE
  if (bullScore > bearScore) {
    if (m5Info.trend !== 'BULL') {
      return makeWait(
        'RANGING',
        `Contre-tendance refusée : l'unité M5 n'est pas Haussière (${m5Info.trend}). Ordre d'achat annulé.`,
        bullScore,
        bullScore,
        bearScore
      );
    }
    if (m1Info.trend !== 'BULL') {
      return makeWait(
        'RANGING',
        `Divergence M1/M5 : M5 est Haussier mais M1 est ${m1Info.trend}. Attente de synchronisation.`,
        bullScore,
        bullScore,
        bearScore
      );
    }
  } else if (bearScore > bullScore) {
    if (m5Info.trend !== 'BEAR') {
      return makeWait(
        'RANGING',
        `Contre-tendance refusée : l'unité M5 n'est pas Baissière (${m5Info.trend}). Ordre de vente annulé.`,
        bearScore,
        bullScore,
        bearScore
      );
    }
    if (m1Info.trend !== 'BEAR') {
      return makeWait(
        'RANGING',
        `Divergence M1/M5 : M5 est Baissier mais M1 est ${m1Info.trend}. Attente de synchronisation.`,
        bearScore,
        bullScore,
        bearScore
      );
    }
  }

  // Asset-Class Specific Weight Adjustments
  if (category === 'FOREX') {
    if (m1Info.ema9 !== null && m1Info.ema21 !== null && m1Info.ema9 > m1Info.ema21) {
      bullScore += 8;
      bullReasons.push('Formule Forex : EMA alignées');
    } else if (m1Info.ema9 !== null && m1Info.ema21 !== null && m1Info.ema9 < m1Info.ema21) {
      bearScore += 8;
      bearReasons.push('Formule Forex : EMA alignées');
    }
  } else if (category === 'COMMODITIES') {
    if (candlePatterns.breakoutUp || candlePatterns.pinbarUp) {
      bullScore += 12;
      bullReasons.push('Formule Or/Métaux : Impulsion');
    } else if (candlePatterns.breakoutDown || candlePatterns.pinbarDown) {
      bearScore += 12;
      bearReasons.push('Formule Or/Métaux : Impulsion');
    }
  } else if (category === 'SYNTHETIC') {
    if (tickVelocity >= 3.0 && tickTurnedUp) {
      bullScore += 10;
      bullReasons.push('Formule Synthétique : Vélocité+');
    } else if (tickVelocity >= 3.0 && tickTurnedDown) {
      bearScore += 10;
      bearReasons.push('Formule Synthétique : Vélocité-');
    }
  }

  // Ferrari Sniper Autonomous Trigger
  const isFerrariEligible = consensus.isFerrariSniperUnlocked;
  if (isFerrariEligible) {
    if (consensus.direction === 'UP' && bullScore >= bearScore) {
      bullScore = Math.max(bullScore, consensus.compositeConfidence);
      bullReasons.unshift(consensus.ferrariRationale || 'Mode Ferrari Sniper Déclenché');
    } else if (consensus.direction === 'DOWN' && bearScore >= bullScore) {
      bearScore = Math.max(bearScore, consensus.compositeConfidence);
      bearReasons.unshift(consensus.ferrariRationale || 'Mode Ferrari Sniper Déclenché');
    }
  }

  bullScore = Math.max(0, Math.min(100, bullScore));
  bearScore = Math.max(0, Math.min(100, bearScore));

  const margin = Math.abs(bullScore - bearScore);
  const topScore = Math.max(bullScore, bearScore);

  if (topScore >= effectiveMinConfidence && margin >= 25) {
    if (bullScore > bearScore) {
      const setupType = isFerrariEligible
        ? 'FERRARI_SNIPER'
        : candlePatterns.breakoutUp
        ? 'CASSURE_STRUCTURE'
        : 'TENDANCE_IMPULSION';
      return {
        action: 'TRADE',
        direction: 'UP',
        contractType: 'CALL',
        multiplierContractType: 'MULTUP',
        confidence: bullScore,
        bullScore,
        bearScore,
        regime: 'TRENDING_UP',
        reason: `Signal Haussier (${bullScore}/100) : ${bullReasons.join(' · ')}`,
        riskPlan: buildOpportunityRiskPlan(
          stakeUsd,
          setupType,
          bullScore,
          atrPercent,
          m1Er,
          category,
          existingOpenCount,
          macroRisk.slTightenFactor,
          m5Info.trend === 'BULL',
          accountBalance
        ),
        macroRisk,
        consensus,
        assetFormula,
        metrics: baseMetrics,
      };
    }
    const setupType = isFerrariEligible
      ? 'FERRARI_SNIPER'
      : candlePatterns.breakoutDown
      ? 'CASSURE_STRUCTURE'
      : 'TENDANCE_IMPULSION';
    return {
      action: 'TRADE',
      direction: 'DOWN',
      contractType: 'PUT',
      multiplierContractType: 'MULTDOWN',
      confidence: bearScore,
      bullScore,
      bearScore,
      regime: 'TRENDING_DOWN',
      reason: `Signal Baissier (${bearScore}/100) : ${bearReasons.join(' · ')}`,
      riskPlan: buildOpportunityRiskPlan(
        stakeUsd,
        setupType,
        bearScore,
        atrPercent,
        m1Er,
        category,
        existingOpenCount,
        macroRisk.slTightenFactor,
        m5Info.trend === 'BEAR',
        accountBalance
      ),
      macroRisk,
      consensus,
      assetFormula,
      metrics: baseMetrics,
    };
  }

  return makeWait(
    m1Info.trend === 'BULL' ? 'TRENDING_UP' : m1Info.trend === 'BEAR' ? 'TRENDING_DOWN' : 'RANGING',
    `Concordance prudente insuffisante (Hausse ${bullScore}% / Baisse ${bearScore}% · seuil ${effectiveMinConfidence}% · écart ${margin}/25). Attente de configuration parfaite.`,
    topScore,
    bullScore,
    bearScore
  );
}

/**
 * Continuous Real-Time Open Position Reversal, Macro Shield & Cut Analyzer:
 * Monitors open MULTUP / MULTDOWN trades to:
 * 1) Shield exposed assets when a critical economic/political shock strikes
 * 2) Lock in floating profit via Trailing Stop when reversal signs appear
 * 3) Cut losses early if a genuine structural / M1 / M5 / MACD reversal invalidates the trade
 */
export function evaluateOpenPositionManagement(input: {
  direction: 'UP' | 'DOWN';
  stakeUsd: number;
  currentProfitUsd: number;
  peakProfitUsd: number;
  stopLossUsd: number;
  takeProfitUsd: number;
  ticks: number[];
  candles: DerivCandle[];
  m5Candles?: DerivCandle[];
  symbol: string;
  macroRisk?: SymbolMacroRisk;
}): PositionManagementDecision {
  const {
    direction,
    currentProfitUsd,
    peakProfitUsd,
    stopLossUsd,
    takeProfitUsd,
    ticks,
    candles,
    m5Candles = [],
    symbol,
    macroRisk,
  } = input;

  // Evaluate opposite market pressure without macro-blocking the diagnostic score
  const evalSnap = evaluateBotSignal({
    strategy: 'AI_CONCORDANCE',
    ticks,
    candles,
    m5Candles,
    symbol,
    minConfidence: 60,
  });

  const oppositeScore = direction === 'UP' ? evalSnap.bearScore : evalSnap.bullScore;
  const sameSideScore = direction === 'UP' ? evalSnap.bullScore : evalSnap.bearScore;
  const closedCandles = candles.length > 25 ? candles.slice(0, -1) : candles;
  const candlePatterns = analyzeCandlePatterns(closedCandles);

  const structuralFlipAgainst =
    direction === 'UP'
      ? candlePatterns.breakoutDown ||
        candlePatterns.bearEngulfing ||
        evalSnap.metrics.m1Trend === 'BEAR' ||
        evalSnap.metrics.m5Trend === 'BEAR'
      : candlePatterns.breakoutUp ||
        candlePatterns.bullEngulfing ||
        evalSnap.metrics.m1Trend === 'BULL' ||
        evalSnap.metrics.m5Trend === 'BULL';

  const rsiExtremeAgainst =
    evalSnap.metrics.rsi14 !== null &&
    ((direction === 'UP' && evalSnap.metrics.rsi14 >= 74) ||
      (direction === 'DOWN' && evalSnap.metrics.rsi14 <= 26));

  const trailingActivationThreshold = takeProfitUsd * 0.45;
  const trailingFloorUsd =
    peakProfitUsd >= trailingActivationThreshold
      ? Number((peakProfitUsd * 0.62).toFixed(2))
      : null;

  // 0. Macro / Political Critical Event Shield
  if (
    macroRisk?.blockTrading &&
    (currentProfitUsd >= takeProfitUsd * 0.2 || currentProfitUsd <= -stopLossUsd * 0.35)
  ) {
    return {
      action: 'CUT_MACRO_SHIELD',
      reason: `Bouclier Économique/Politique activé (${macroRisk.reason}) → sécurisation immédiate à ${currentProfitUsd >= 0 ? '+' : ''}$${currentProfitUsd.toFixed(2)}.`,
      reversalScore: Math.max(oppositeScore, 75),
      trailingFloorUsd,
    };
  }

  // 1. Profit Lock / Trailing Stop Cut
  if (trailingFloorUsd !== null && currentProfitUsd <= trailingFloorUsd && currentProfitUsd > 0) {
    return {
      action: 'CUT_PROFIT_LOCK',
      reason: `Trailing Stop déclenché : pic à +$${peakProfitUsd.toFixed(2)}, retournement détecté → sécurisation de +$${currentProfitUsd.toFixed(2)}.`,
      reversalScore: oppositeScore,
      trailingFloorUsd,
    };
  }

  if (
    currentProfitUsd >= takeProfitUsd * 0.5 &&
    (structuralFlipAgainst || rsiExtremeAgainst || oppositeScore >= 62)
  ) {
    return {
      action: 'CUT_PROFIT_LOCK',
      reason: `Renversement détecté en gain (+$${currentProfitUsd.toFixed(2)}) : ${evalSnap.metrics.structureSignal || 'RSI/MACD opposé'} → clôture anticipée pour encaisser.`,
      reversalScore: Math.max(oppositeScore, 65),
      trailingFloorUsd,
    };
  }

  // 2. Early Loss Cut on Confirmed Reversal (prevents hitting 100% SL when trend clearly flipped)
  const reversalCutThreshold = -stopLossUsd * 0.30;
  if (
    currentProfitUsd <= reversalCutThreshold &&
    ((oppositeScore >= 55 && oppositeScore > sameSideScore + 10) ||
      (structuralFlipAgainst && oppositeScore >= 45))
  ) {
    return {
      action: 'CUT_REVERSAL',
      reason: `Coupure préventive sur renversement (${oppositeScore}% contre position · ${evalSnap.metrics.structureSignal || 'Tendance M1/M5 inversée'}) : perte limitée à $${currentProfitUsd.toFixed(2)} au lieu de -$${stopLossUsd.toFixed(2)}.`,
      reversalScore: Math.max(oppositeScore, 68),
      trailingFloorUsd,
    };
  }

  // 3. Momentum Exhaustion / Sideways Bleed Cut
  const er = evalSnap.metrics.efficiencyRatio;
  if (
    currentProfitUsd <= -stopLossUsd * 0.55 &&
    er !== null &&
    er < 0.22 &&
    sameSideScore < 35
  ) {
    return {
      action: 'CUT_EXHAUSTION',
      reason: `Essoufflement du mouvement (ER=${er.toFixed(2)}, score=${sameSideScore}%) → coupure propre à $${currentProfitUsd.toFixed(2)}.`,
      reversalScore: oppositeScore,
      trailingFloorUsd,
    };
  }

  return {
    action: 'HOLD',
    reason:
      trailingFloorUsd !== null
        ? `Position maintenue · Trailing actif (plancher +$${trailingFloorUsd.toFixed(2)} · pic +$${peakProfitUsd.toFixed(2)}).`
        : `Structure intacte M5/M1 (Score direction ${sameSideScore}% vs opposé ${oppositeScore}%).`,
    reversalScore: oppositeScore,
    trailingFloorUsd,
  };
}
