import { aiSignalBroadcaster, type BotTrackRecord, type LiveSocialSignal } from './aiSignalBroadcaster';
import { derivClient, POPULAR_DERIV_SYMBOLS } from './derivWsClient';
import { replaceMarketSignal } from './aiSignalReplacement';

type PersonaConfig = {
  uid: string;
  name: string;
  badge: string;
  avatarColor: string;
  baseWinRate: number;
  initialWins: number;
  initialLosses: number;
  profitFactor: number;
  winStreak: number;
  totalPnL: number;
  followers: number;
  preferredSymbols: string[];
  style: string;
  strategyFormula: string;
};

type BroadcasterInternals = {
  signals: LiveSocialSignal[];
  signalHistory: LiveSocialSignal[];
  getTrackRecords(): BotTrackRecord[];
  getSymbolDirectionConsensus(symbol: string, spot: number): { action: 'BUY' | 'SELL' };
  createSignalObject(
    id: string,
    persona: PersonaConfig,
    symbol: string,
    displayName: string,
    action: 'BUY' | 'SELL',
    spot: number,
    createdAt: number,
    consensus: { action: 'BUY' | 'SELL' }
  ): LiveSocialSignal;
  listenToSymbolTicks(symbol: string): void;
  emit(): void;
  refreshOrRotateSignals(): void;
};

let installed = false;

/** Replace, rather than stack, the current signal whenever an AI publishes on a market. */
export function installMarketSignalReplacementPolicy(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const broadcaster = aiSignalBroadcaster as unknown as BroadcasterInternals;
  broadcaster.refreshOrRotateSignals = () => {
    const symbols = ['R_100', '1HZ100V', 'R_75', 'R_50', 'R_25', 'cryBTCUSD', 'cryETHUSD', 'JD100', 'BOOM1000', 'CRASH1000'];
    const records = broadcaster.getTrackRecords();
    if (records.length === 0) return;

    const symbol = symbols[Math.floor(Math.random() * symbols.length)];
    const record = records[Math.floor(Math.random() * records.length)];
    const market = POPULAR_DERIV_SYMBOLS.find((item) => item.symbol === symbol);
    const displayName = market?.displayName || symbol;
    const spot = derivClient.getLatestSpot(symbol) || market?.initialPrice || 1000;
    const consensus = broadcaster.getSymbolDirectionConsensus(symbol, spot);
    const persona: PersonaConfig = {
      uid: record.uid,
      name: record.name,
      badge: record.badge,
      avatarColor: record.avatarColor,
      baseWinRate: record.winRatePct,
      initialWins: record.winsCount,
      initialLosses: record.lossesCount,
      profitFactor: record.profitFactor,
      winStreak: record.currentWinStreak,
      totalPnL: record.totalPnLUsd,
      followers: record.followers,
      preferredSymbols: record.preferredSymbols,
      style: record.style,
      strategyFormula: record.strategyFormula,
    };
    const createdAt = Date.now();
    const nextSignal = broadcaster.createSignalObject(
      `ai_sig_${symbol}_${createdAt}`,
      persona,
      symbol,
      displayName,
      consensus.action,
      spot,
      createdAt,
      consensus
    );

    broadcaster.listenToSymbolTicks(symbol);
    const replacement = replaceMarketSignal(broadcaster.signals, broadcaster.signalHistory, nextSignal);
    broadcaster.signals = replacement.signals;
    broadcaster.signalHistory = replacement.history;
    broadcaster.emit();
  };
}
