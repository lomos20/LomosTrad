import React, {useState, useEffect} from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Wallet,
  RefreshCw,
  Settings,
  ChevronDown,
  Check,
  RotateCcw,
  Bot
} from 'lucide-react';
import {
  derivClient,
  DerivAuthorizeInfo,
  DerivConnectionStatus
} from '../services/derivWsClient';
import {autonomousTrader, AutonomousEngineState} from '../services/autonomousTrader';

interface DerivAccountBarProps {
  onOpenSettings: () => void;
  onOpenAutoBot?: () => void;
}

export const DerivAccountBar: React.FC<DerivAccountBarProps> = ({ onOpenSettings, onOpenAutoBot }) => {
  const [status, setStatus] = useState<DerivConnectionStatus>(derivClient.getStatus());
  const [auth, setAuth] = useState<DerivAuthorizeInfo>(derivClient.getAuthInfo());
  const [accountMode, setAccountMode] = useState<'DEMO' | 'REAL'>(derivClient.getAccountMode());
  const [balance, setBalance] = useState<number>(derivClient.getBalance());
  const [currency, setCurrency] = useState<string>(derivClient.getCurrency());
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [autoState, setAutoState] = useState<AutonomousEngineState>(() => autonomousTrader.getState());

  useEffect(() => {
    derivClient.connect();

    const unsubStatus = derivClient.onStatusChange(setStatus);
    const unsubAuth = derivClient.onAuthChange((newAuth) => {
      if (newAuth) {
        setAuth(newAuth);
      }
      setAccountMode(derivClient.getAccountMode());
      setBalance(derivClient.getBalance());
      setCurrency(derivClient.getCurrency());
    });
    const unsubBal = derivClient.onBalanceChange((bal, curr) => {
      setBalance(bal);
      if (curr) setCurrency(curr);
    });
    const unsubAuto = autonomousTrader.subscribe(setAutoState);

    return () => {
      unsubStatus();
      unsubAuth();
      unsubBal();
      unsubAuto();
    };
  }, []);

  const handleSwitchMode = (mode: 'DEMO' | 'REAL') => {
    derivClient.setAccountMode(mode);
    setAccountMode(mode);
    setBalance(derivClient.getBalance());
    setCurrency(derivClient.getCurrency());
    setDropdownOpen(false);
  };

  const handleSwitchAccount = (loginid: string) => {
    derivClient.switchAccount(loginid);
    setAccountMode(derivClient.getAccountMode());
    setBalance(derivClient.getBalance());
    setCurrency(derivClient.getCurrency());
    setDropdownOpen(false);
  };

  const handleResetDemo = () => {
    derivClient.resetDemoBalance();
    setBalance(derivClient.getBalance());
  };

  const isReal = accountMode === 'REAL';
  const isDemo = accountMode === 'DEMO';
  const isDerivSynced = derivClient.isLiveSyncedWithDeriv();
  const isTokenAuthorized = status === 'AUTHORIZED';

  const statusLabel = isDerivSynced
    ? 'Synchronisé Deriv'
    : isDemo && isTokenAuthorized
    ? 'Démo Local (Jeton Réel lié)'
    : isDemo && status !== 'ERROR' && status !== 'CONNECTING'
    ? 'Simulateur Démo'
    : status === 'CONNECTING'
    ? 'Connexion…'
    : status === 'ERROR'
    ? 'Jeton rejeté'
    : isDemo
    ? 'Simulateur Démo'
    : 'Déconnecté';

  const statusDotClass = isDerivSynced
    ? 'bg-emerald-400'
    : isDemo && status !== 'ERROR'
    ? 'bg-amber-400'
    : status === 'CONNECTING'
    ? 'bg-amber-400'
    : 'bg-rose-500';

  const accountList = auth.account_list && auth.account_list.length > 0
    ? auth.account_list
    : [
        { loginid: 'DOT91799565', currency: 'USD', is_virtual: 1, account_type: 'demo', balance: 10000 },
        { loginid: 'ROT90716349', currency: 'USD', is_virtual: 0, account_type: 'real', balance: 0.02 },
      ];

  return (
    <div className="w-full bg-[#091122] border-b border-[#1A2942] px-4 py-2 text-xs">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        {/* Left: Real / Demo Switcher & Balance */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          {/* Segmented Real / Demo Button */}
          <div className="flex items-center p-0.5 rounded-xl bg-[#060B16] border border-[#1A2942]">
            <button
              type="button"
              onClick={() => handleSwitchMode('REAL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                isReal
                  ? 'bg-emerald-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Real
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('DEMO')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                isDemo
                  ? 'bg-teal-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Demo
            </button>
          </div>

          {/* Account ID Badge */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setDropdownOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition-colors ${
                isReal
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-teal-500/15 border-teal-500/40 text-teal-300'
              }`}
            >
              {isReal ? (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5 text-teal-400" />
              )}
              <span className="font-mono text-xs">{auth.loginid}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {dropdownOpen && (
              <div
                className="absolute left-0 top-full mt-1.5 w-72 rounded-xl bg-[#0D1829] border border-[#1A2942] shadow-2xl p-2 z-50 space-y-1"
                onMouseLeave={() => setDropdownOpen(false)}
              >
                <div className="text-[10px] text-slate-400 px-2 py-1 font-semibold uppercase tracking-wider">
                  Comptes Deriv Disponibles
                </div>

                {accountList.map((acc) => {
                  const accIsVirtual = acc.is_virtual === 1 || acc.loginid.startsWith('VRTC') || acc.loginid.startsWith('DOT');
                  const isActive = (accIsVirtual && isDemo) || (!accIsVirtual && isReal && auth.loginid === acc.loginid);
                  const liveAccBal = derivClient.getAccountBalance(acc.loginid);
                  const displayBal =
                    liveAccBal?.balance ??
                    (accIsVirtual && !isDerivSynced ? balance : acc.balance);
                  const displayCurr = liveAccBal?.currency ?? acc.currency ?? 'USD';

                  return (
                    <button
                      key={acc.loginid}
                      type="button"
                      onClick={() => handleSwitchAccount(acc.loginid)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors ${
                        isActive
                          ? accIsVirtual
                            ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'hover:bg-[#14233D] text-slate-300'
                      }`}
                    >
                      <div>
                        <div className="font-mono font-bold text-xs">{acc.loginid}</div>
                        <div className="text-[10px] text-slate-400">
                          {accIsVirtual ? 'Compte Démo Deriv' : 'Compte Réel Deriv'}
                          {typeof displayBal === 'number'
                            ? ` · ${displayBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${displayCurr}`
                            : ''}
                        </div>
                      </div>
                      {isActive && (
                        <Check className={`w-4 h-4 ${accIsVirtual ? 'text-teal-400' : 'text-emerald-400'}`} />
                      )}
                    </button>
                  );
                })}

                <div className="pt-1 border-t border-[#1A2942]">
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenSettings();
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs text-teal-400 hover:text-teal-300 flex items-center gap-1.5"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Gérer jetons &amp; paramètres API
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Live Balance */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#060B16] border border-[#1A2942]">
            <Wallet className="w-4 h-4 text-teal-400 shrink-0" />
            <div className="flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-slate-400 text-[11px]">Solde :</span>
              <span className="font-bold text-sm text-white">
                {currency === 'USD' ? '$' : ''}
                {balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-teal-400 font-semibold">{currency}</span>
            </div>

            {/* Reset Demo Balance button (for local simulator) */}
            {isDemo && !isDerivSynced && (
              <button
                type="button"
                onClick={handleResetDemo}
                title="Réinitialiser le solde démo local à $10,000.00"
                className="ml-1 p-1 rounded hover:bg-[#14233D] text-slate-400 hover:text-teal-300"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Right: Autonomous Status, Deriv API status & Settings */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {onOpenAutoBot && (
            <button
              type="button"
              onClick={onOpenAutoBot}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[11px] transition-colors ${
                autoState.activePositions.length > 0
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : autoState.engineStatus === 'SCANNING' || autoState.engineStatus === 'COOLDOWN'
                  ? 'bg-teal-500/15 border-teal-500/40 text-teal-300'
                  : 'bg-[#060B16] border-[#1A2942] text-slate-400 hover:text-white'
              }`}
              title={autoState.statusMessage}
            >
              <Bot className="w-3.5 h-3.5 shrink-0" />
              {autoState.activeOpenMarketCount > 0 ? (() => {
                const totalFloating = autoState.activePositions
                  .filter((p) => !p.isMarketClosed)
                  .reduce((sum, p) => sum + p.currentProfitUsd, 0);
                return (
                  <span>
                    {autoState.activeOpenMarketCount}/{autoState.maxOpenPositions} Pos{' '}
                    {totalFloating >= 0 ? '+' : ''}
                    ${totalFloating.toFixed(2)}
                    {autoState.closedMarketPositionsCount > 0 ? ` (+${autoState.closedMarketPositionsCount} fermé=0)` : ''}
                  </span>
                );
              })() : autoState.closedMarketPositionsCount > 0 ? (
                <span>
                  {autoState.remainingOpenSlots}/{autoState.maxOpenPositions} Dispo ({autoState.closedMarketPositionsCount} fermé=0) · Auto {autoState.config.riskPercent}%
                </span>
              ) : (
                <span>
                  Auto {autoState.config.riskPercent}% (${autoState.stakeCalc.stake.toFixed(2)}) · ≥{autoState.config.minConfidence}% · {autoState.config.autoEnabled ? '24/7' : 'Pause'}
                </span>
              )}
            </button>
          )}

          <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
            <span className={`w-2 h-2 rounded-full ${statusDotClass} ${status === 'CONNECTING' ? 'animate-pulse' : ''}`} />
            <span>Deriv : {statusLabel}</span>
          </div>

          <button
            type="button"
            onClick={() => derivClient.reconnect()}
            title="Reconnexion flux Deriv"
            className="p-1.5 rounded-lg bg-[#060B16] border border-[#1A2942] hover:border-teal-500/50 text-slate-300 hover:text-white transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${status === 'CONNECTING' ? 'animate-spin text-teal-400' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#060B16] border border-[#1A2942] hover:border-teal-500/50 text-slate-300 hover:text-white text-xs font-medium transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-teal-400" />
            <span>Jeton &amp; App ID</span>
          </button>
        </div>
      </div>
    </div>
  );
};
