import React, {useState, useEffect} from 'react';
import {
  X,
  Key,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  RefreshCw,
  ExternalLink,
  ShieldAlert,
  Info,
  Terminal
} from 'lucide-react';
import {
  derivClient,
  DerivAuthorizeInfo,
  DerivConnectionStatus,
  DerivLogEntry,
  DEFAULT_USER_TOKEN,
  DEFAULT_USER_APP_ID
} from '../services/derivWsClient';

interface DerivSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const DerivSettingsModal: React.FC<DerivSettingsModalProps> = ({ open, onClose }) => {
  const [tokenInput, setTokenInput] = useState(derivClient.getToken());
  const [demoTokenInput, setDemoTokenInput] = useState(derivClient.getDemoToken());
  const [appIdInput, setAppIdInput] = useState(derivClient.getAppId());
  const [showToken, setShowToken] = useState(false);
  const [showDemoToken, setShowDemoToken] = useState(false);
  const [status, setStatus] = useState<DerivConnectionStatus>(derivClient.getStatus());
  const [rawAuth, setRawAuth] = useState<DerivAuthorizeInfo | null>(derivClient.getRawAuthorizeInfo());
  const [accountMode, setAccountMode] = useState<'DEMO' | 'REAL'>(derivClient.getAccountMode());
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [recentLogs, setRecentLogs] = useState<DerivLogEntry[]>(derivClient.getLogs().slice(0, 6));

  useEffect(() => {
    if (open) {
      setTokenInput(derivClient.getToken());
      setDemoTokenInput(derivClient.getDemoToken());
      setAppIdInput(derivClient.getAppId());
      setStatus(derivClient.getStatus());
      setRawAuth(derivClient.getRawAuthorizeInfo());
      setAccountMode(derivClient.getAccountMode());
      setSavedSuccess(false);
      setRecentLogs(derivClient.getLogs().slice(0, 6));
    }
  }, [open]);

  useEffect(() => {
    const unsubStatus = derivClient.onStatusChange(setStatus);
    const unsubAuth = derivClient.onAuthChange(() => {
      setRawAuth(derivClient.getRawAuthorizeInfo());
      setAccountMode(derivClient.getAccountMode());
    });
    const unsubLog = derivClient.onLog(() => {
      setRecentLogs(derivClient.getLogs().slice(0, 6));
    });
    return () => {
      unsubStatus();
      unsubAuth();
      unsubLog();
    };
  }, []);

  if (!open) return null;

  const handleSaveAndReconnect = (e: React.FormEvent) => {
    e.preventDefault();
    derivClient.setCredentials(tokenInput, appIdInput, demoTokenInput);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  const handleResetToUserDefaults = () => {
    setTokenInput(DEFAULT_USER_TOKEN);
    setDemoTokenInput('');
    setAppIdInput(DEFAULT_USER_APP_ID);
    derivClient.setCredentials(DEFAULT_USER_TOKEN, DEFAULT_USER_APP_ID, '');
  };

  const handleSwitchToDemo = () => {
    derivClient.setAccountMode('DEMO');
    setAccountMode('DEMO');
    onClose();
  };

  const isDemo = accountMode === 'DEMO';
  const scopes = rawAuth?.scopes || [];
  const hasTradeScope = scopes.includes('trade');
  const lastErr = derivClient.getLastError();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl bg-[#0D1829] border border-[#1A2942] shadow-2xl p-6 space-y-5 text-slate-100 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#1A2942]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-300">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Paramètres API Deriv (Réel &amp; Démo)</h2>
              <p className="text-xs text-slate-400">Jeton LomsTrad &amp; connexion WebSocket officielle v3</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#14233D]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Demo Mode Quick Activation Banner */}
        <div className="p-3.5 rounded-xl bg-teal-500/10 border border-teal-500/30 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-teal-300">
            <ShieldAlert className="w-5 h-5 shrink-0 text-teal-400" />
            <div>
              <div className="font-bold">Mode Démo Sécurisé ($10 000 USD)</div>
              <div className="text-[11px] text-slate-300">
                Exécute vos tests sans engager votre capital réel (ou sur votre compte VRTC si un jeton Démo est fourni).
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSwitchToDemo}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs whitespace-nowrap transition-colors ${
              isDemo ? 'bg-teal-500 text-slate-950' : 'bg-[#14233D] text-teal-300 hover:bg-teal-500/20'
            }`}
          >
            {isDemo ? 'Mode Démo Actif' : 'Activer Démo'}
          </button>
        </div>

        {/* Status Callout for Token */}
        <div
          className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs ${
            status === 'AUTHORIZED'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : status === 'CONNECTING' || status === 'CONNECTED'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {status === 'AUTHORIZED' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <div className="space-y-1.5 w-full">
            <div className="font-bold">
              {status === 'AUTHORIZED' && rawAuth
                ? `Jeton Deriv Validé (${rawAuth.is_virtual === 1 ? 'Compte Démo' : 'Compte Réel'} : ${rawAuth.loginid})`
                : status === 'CONNECTING' || status === 'CONNECTED'
                ? 'Vérification du jeton en cours auprès de Deriv…'
                : 'Jeton Deriv : Non autorisé ou rejeté par le serveur'}
            </div>

            {status === 'ERROR' && (
              <div className="text-[11px] text-slate-300 space-y-1 pt-0.5">
                <p>
                  {lastErr || `Le jeton ${tokenInput.slice(0, 15)}... n'a pas pu être autorisé par Deriv.`}
                </p>
                <p className="text-slate-400">
                  Vérifiez que votre jeton créé sur Deriv possède les autorisations <em>Commerce (Trade)</em> et <em>Gestion des comptes</em>, et que votre App ID correspond à votre application PAT (ex : <code>358DylOGsK6Q6kWtYVMUj</code>).
                </p>
              </div>
            )}

            {status === 'AUTHORIZED' && rawAuth && (
              <div className="text-[11px] text-slate-300 space-y-1.5">
                <div className="font-mono grid grid-cols-2 gap-1">
                  <div>Compte : <span className="font-bold text-white">{rawAuth.loginid}</span></div>
                  <div>
                    Solde : <span className="font-bold text-emerald-400">{rawAuth.balance} {rawAuth.currency}</span>
                  </div>
                  {rawAuth.fullname && (
                    <div className="col-span-2 truncate">Titulaire : <span className="text-white">{rawAuth.fullname}</span></div>
                  )}
                </div>

                {scopes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    <span className="text-[10px] text-slate-400 mr-1">Autorisations :</span>
                    {scopes.map((sc) => (
                      <span
                        key={sc}
                        className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300"
                      >
                        {sc}
                      </span>
                    ))}
                  </div>
                )}

                {!hasTradeScope && (
                  <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] text-amber-300">
                    Attention : la permission <strong>trade (Commerce)</strong> semble absente de ce jeton. Les ordres pourraient être refusés.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Credentials Form */}
        <form onSubmit={handleSaveAndReconnect} className="space-y-4">
          {/* Primary Deriv Personal Access Token */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
              <span>Jeton Principal Deriv (API Token)</span>
              <a
                href="https://app.deriv.com/account/api-token"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10px] text-teal-400 hover:underline flex items-center gap-1 font-normal"
              >
                <span>Gérer sur Deriv</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </label>
            <div className="relative">
              <input
                type={showToken ? 'text' : 'password'}
                required
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Votre jeton API Deriv (ex: pat_...)"
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-[#060B16] border border-[#1A2942] font-mono text-xs text-white focus:outline-none focus:border-teal-500"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Votre jeton <strong>LomsTrad</strong> (<code>pat_0aa5...5a7d</code>) est configuré par défaut avec Commerce, Gestion des comptes, Infos App et Paiements.
            </p>
          </div>

          {/* Optional Separate Demo Token */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
              <span>Jeton Compte Démo Deriv (Optionnel)</span>
              <span className="text-[10px] text-slate-400 font-normal">VRTC · Facultatif</span>
            </label>
            <div className="relative">
              <input
                type={showDemoToken ? 'text' : 'password'}
                value={demoTokenInput}
                onChange={(e) => setDemoTokenInput(e.target.value)}
                placeholder="Laissez vide pour utiliser le simulateur Démo local ($10,000)"
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-[#060B16] border border-[#1A2942] font-mono text-xs text-white focus:outline-none focus:border-teal-500"
              />
              <button
                type="button"
                onClick={() => setShowDemoToken((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                {showDemoToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Deriv App ID */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
              <span>App ID Deriv (PAT Alphanumérique ou Numérique)</span>
              <span className="text-[10px] text-teal-400 font-normal">LomsTrada : 358DylOGsK6Q6kWtYVMUj</span>
            </label>
            <input
              type="text"
              required
              value={appIdInput}
              onChange={(e) => setAppIdInput(e.target.value)}
              placeholder="358DylOGsK6Q6kWtYVMUj"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#060B16] border border-[#1A2942] font-mono text-xs text-white focus:outline-none focus:border-teal-500"
            />
            <div className="flex items-start gap-1.5 text-[11px] text-slate-500 mt-1">
              <Info className="w-3.5 h-3.5 shrink-0 text-slate-400 mt-0.5" />
              <span>
                {tokenInput.trim().startsWith('pat_') || !/^\d+$/.test(appIdInput.trim()) ? (
                  <>
                    Endpoint Options API actif : <code className="text-slate-300">api.derivws.com/trading/v1/options/ws</code> (OTP sécurisé)
                  </>
                ) : (
                  <>
                    Endpoint WebSocket v3 actif : <code className="text-slate-300">wss://ws.derivws.com/websockets/v3?app_id={appIdInput.trim() || '1089'}</code>
                  </>
                )}
              </span>
            </div>
          </div>

          {savedSuccess && (
            <div className="p-2.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>Identifiants enregistrés ! Connexion Deriv en cours…</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleResetToUserDefaults}
              className="text-xs text-slate-400 hover:text-slate-200 underline underline-offset-2"
            >
              Rétablir jeton LomsTrad
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => derivClient.reconnect()}
                className="px-3.5 py-2 rounded-xl bg-[#14233D] hover:bg-[#1E3254] text-slate-200 text-xs font-semibold flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tester connexion
              </button>

              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-bold shadow-lg"
              >
                Enregistrer &amp; Connecter
              </button>
            </div>
          </div>
        </form>

        {/* Diagnostic Log Preview */}
        {recentLogs.length > 0 && (
          <div className="p-3 rounded-xl bg-[#060B16] border border-[#1A2942] space-y-1.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <Terminal className="w-3.5 h-3.5 text-teal-400" />
              <span>Journal de connexion en direct</span>
            </div>
            <div className="space-y-1 max-h-28 overflow-y-auto font-mono text-[10px]">
              {recentLogs.map((log) => (
                <div
                  key={log.id}
                  className={
                    log.level === 'error'
                      ? 'text-rose-400'
                      : log.level === 'warn'
                      ? 'text-amber-300'
                      : log.level === 'trade'
                      ? 'text-emerald-400'
                      : 'text-slate-300'
                  }
                >
                  [{new Date(log.ts * 1000).toLocaleTimeString()}] {log.message}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quick Links */}
        <div className="pt-3 border-t border-[#1A2942] flex items-center justify-between text-[11px] text-slate-400">
          <span>Documentation Deriv API v3</span>
          <a
            href="https://api.deriv.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-teal-400 hover:underline flex items-center gap-1"
          >
            <span>api.deriv.com</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
};
