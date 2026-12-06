import {useCallback, useEffect, useRef, useState} from 'react';
import {AssetSymbol, Candle, LiveTick, Timeframe} from '../../shared/types';
import {derivClient} from '../services/derivWsClient';

const CORE_DERIV_SYMBOLS: Record<string, string> = {
  XAUUSD: 'frxXAUUSD',
  BTCUSD: 'cryBTCUSD',
  EURUSD: 'frxEURUSD',
};

export function isCoreAssetSymbol(symbol: string): boolean {
  return symbol === 'BTCUSD' || symbol === 'XAUUSD' || symbol === 'EURUSD';
}

export function resolveDerivSymbol(symbol: string): string {
  return CORE_DERIV_SYMBOLS[symbol] || symbol;
}

const TF_GRANULARITY: Record<Timeframe, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M45: 900, // M45 always fetches M15 from Deriv so backend constructs M15x3
  H1: 3600,
  H4: 14400,
  D1: 86400,
  W1: 604800,
};

export type ClientDerivStatus = 'CONNECTING' | 'CONNECTED' | 'UNAVAILABLE';

/**
 * Connects directly from the user's Android/browser network to Deriv Public WS
 * (`wss://ws.derivws.com/websockets/v3?app_id=1089`), subscribes to real-time OHLC
 * updates for ANY Deriv market (Forex, Commodities, Crypto, Indices, Synthetics),
 * falls back cleanly to closed historical candles + authenticated derivClient if a market is closed,
 * and relays verified candles for ALL symbols to backend SQLite cache.
 */
export function useClientDerivBridge(
  symbol: AssetSymbol,
  timeframe: Timeframe,
  onSynced?: () => void,
  onLiveData?: (payload: {symbol: string; timeframe: Timeframe; candles: Candle[]; tick: LiveTick | null; isSnapshot: boolean}) => void
) {
  const [derivStatus, setDerivStatus] = useState<ClientDerivStatus>('CONNECTING');
  const [lastDerivPrice, setLastDerivPrice] = useState<number | null>(null);
  const [attemptSeq, setAttemptSeq] = useState(0);
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;
  const onLiveDataRef = useRef(onLiveData);
  onLiveDataRef.current = onLiveData;

  const reconnectDeriv = useCallback(() => {
    setDerivStatus('CONNECTING');
    setAttemptSeq((s) => s + 1);
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let disposed = false;
    let lastRelayMs = 0;
    let candlesBuffer: Candle[] = [];
    let triedWithoutSubscribe = false;
    let receivedSnapshot = false;

    const targetTf: Timeframe = timeframe === 'M45' ? 'M15' : timeframe;
    const gran = TF_GRANULARITY[timeframe];
    const derivSym = resolveDerivSymbol(symbol);
    const core = isCoreAssetSymbol(symbol);

    const publishSnapshot = async (normalized: Candle[], sourceLabel: string) => {
      if (disposed || normalized.length === 0) return;
      receivedSnapshot = true;
      candlesBuffer = normalized;
      const latestBar = normalized[normalized.length - 1];
      const nowSec = Math.floor(Date.now() / 1000);
      setLastDerivPrice(latestBar.close);
      setDerivStatus('CONNECTED');

      const tick: LiveTick = {
        symbol,
        price: latestBar.close,
        timestamp: nowSec,
        timestampMs: Date.now(),
        source: sourceLabel,
      };
      onLiveDataRef.current?.({
        symbol,
        timeframe: targetTf,
        candles: normalized,
        tick,
        isSnapshot: true,
      });

      // Relay ALL Deriv symbols to backend SQLite cache (throttle/snapshot)
      await fetch('/api/market/deriv-relay', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({symbol, timeframe: targetTf, candles: normalized}),
      }).catch(() => undefined);
      if (core) {
        onSyncedRef.current?.();
      }
    };

    const requestCandles = (subscribe: boolean) => {
      ws?.send(
        JSON.stringify({
          ticks_history: derivSym,
          adjust_start_time: 1,
          count: 250,
          end: 'latest',
          style: 'candles',
          granularity: gran,
          ...(subscribe ? {subscribe: 1} : {}),
        })
      );
    };

    const fallbackViaAuthorizedClient = async () => {
      if (disposed || receivedSnapshot) return;
      try {
        const hist = await derivClient.fetchCandlesHistory(derivSym, gran, 250);
        if (!disposed && !receivedSnapshot && hist.length > 0) {
          const nowSec = Math.floor(Date.now() / 1000);
          const normalized: Candle[] = hist.map((c) => ({
            time: c.time,
            closeTime: c.time + gran,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            isClosed: c.time + gran <= nowSec,
            source: 'Deriv Authorized WS',
          }));
          await publishSnapshot(normalized, 'Deriv Authorized WS');
        }
      } catch {
        // ignore fallback error
      }
    };

    const connect = () => {
      if (disposed) return;
      setDerivStatus('CONNECTING');
      setLastDerivPrice(null);

      try {
        ws = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=1089');
      } catch {
        setDerivStatus('UNAVAILABLE');
        void fallbackViaAuthorizedClient();
        return;
      }

      const fallbackTimer = setTimeout(() => {
        if (!receivedSnapshot) {
          void fallbackViaAuthorizedClient();
        }
      }, 3200);

      const connectTimeout = setTimeout(() => {
        if (ws && ws.readyState !== WebSocket.OPEN) {
          setDerivStatus('UNAVAILABLE');
          try {
            ws.close();
          } catch {
            // ignore
          }
          void fallbackViaAuthorizedClient();
        }
      }, 6500);

      ws.onopen = () => {
        clearTimeout(connectTimeout);
        if (disposed) return;
        setDerivStatus('CONNECTED');
        requestCandles(true);
      };

      ws.onmessage = async (evt) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(String(evt.data)) as {
            msg_type?: string;
            error?: {code?: string; message?: string};
            candles?: Array<{epoch: number; open: number; high: number; low: number; close: number}>;
            ohlc?: {open_time: number; epoch?: number; open: string; high: string; low: string; close: string};
          };

          if (msg.error) {
            if (!triedWithoutSubscribe && msg.msg_type === 'ticks_history') {
              triedWithoutSubscribe = true;
              requestCandles(false);
            } else if (!receivedSnapshot) {
              void fallbackViaAuthorizedClient();
            }
            return;
          }

          const nowSec = Math.floor(Date.now() / 1000);

          if (msg.msg_type === 'candles' && Array.isArray(msg.candles) && msg.candles.length > 0) {
            clearTimeout(fallbackTimer);
            const normalized: Candle[] = msg.candles.map((c) => ({
              time: Number(c.epoch),
              closeTime: Number(c.epoch) + gran,
              open: Number(c.open),
              high: Number(c.high),
              low: Number(c.low),
              close: Number(c.close),
              isClosed: Number(c.epoch) + gran <= nowSec,
              source: 'Deriv Public WS (Client)',
            }));
            await publishSnapshot(normalized, 'Deriv Public WS (Client)');
          } else if (msg.msg_type === 'ohlc' && msg.ohlc) {
            const openTime = Number(msg.ohlc.open_time);
            const bar: Candle = {
              time: openTime,
              closeTime: openTime + gran,
              open: Number(msg.ohlc.open),
              high: Number(msg.ohlc.high),
              low: Number(msg.ohlc.low),
              close: Number(msg.ohlc.close),
              isClosed: openTime + gran <= nowSec,
              source: 'Deriv Public WS (Client)',
            };
            setLastDerivPrice(bar.close);

            if (candlesBuffer.length > 0) {
              const last = candlesBuffer[candlesBuffer.length - 1];
              if (last.time === bar.time) {
                candlesBuffer = [...candlesBuffer.slice(0, -1), bar];
              } else if (bar.time > last.time) {
                candlesBuffer = [...candlesBuffer.slice(0, -1), {...last, isClosed: true}, bar].slice(-300);
              }
            } else {
              candlesBuffer = [bar];
            }

            const tickEpoch = msg.ohlc.epoch ? Number(msg.ohlc.epoch) : nowSec;
            const tick: LiveTick = {
              symbol,
              price: bar.close,
              timestamp: tickEpoch,
              timestampMs: Date.now(),
              source: 'Deriv Public WS (Client)',
            };
            onLiveDataRef.current?.({
              symbol,
              timeframe: targetTf,
              candles: candlesBuffer,
              tick,
              isSnapshot: false,
            });

            // Throttle live OHLC relay to backend every 5s max across all symbols
            if (Date.now() - lastRelayMs > 5000) {
              lastRelayMs = Date.now();
              await fetch('/api/market/deriv-relay', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({symbol, timeframe: targetTf, candles: [bar]}),
              }).catch(() => undefined);
              if (core) {
                onSyncedRef.current?.();
              }
            }
          }
        } catch {
          // ignore transient message error
        }
      };

      ws.onerror = () => {
        clearTimeout(connectTimeout);
        if (!disposed) {
          setDerivStatus('UNAVAILABLE');
          void fallbackViaAuthorizedClient();
        }
      };

      ws.onclose = () => {
        clearTimeout(connectTimeout);
        clearTimeout(fallbackTimer);
      };
    };

    const timer = setTimeout(connect, 180);

    return () => {
      disposed = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [symbol, timeframe, attemptSeq]);

  return {derivStatus, lastDerivPrice, reconnectDeriv};
}
