import { createRoot } from 'react-dom/client';
import { RegistrationGate } from './components/RegistrationGate';
import { installMarketSignalReplacementPolicy } from './services/installMarketSignalReplacementPolicy';
import './index.css';

// Install synchronously before the broadcaster's delayed initialization.
installMarketSignalReplacementPolicy();

createRoot(document.getElementById('root')!).render(<RegistrationGate />);
