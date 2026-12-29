import { createRoot } from 'react-dom/client';
import './styles/index.css';
import Diary from './components/Diary';

createRoot(document.getElementById('root')!).render(<Diary />);
