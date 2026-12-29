import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App';

// StrictMode は使わない: スクロールの動きは表示後に一度だけ取り付ける。
createRoot(document.getElementById('root')!).render(<App />);
