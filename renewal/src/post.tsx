import { createRoot } from 'react-dom/client';
import './styles/index.css';
import Post from './components/Post';

createRoot(document.getElementById('root')!).render(<Post />);
