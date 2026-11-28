import {createRoot} from 'react-dom/client';
import Chameleon from './App';
import './styles/global.css';
createRoot(document.getElementById('root')!).render(<div className="app-shell"><Chameleon/><footer className="site-footer"><a href="https://bluwaterdogz.github.io/" target="_blank" rel="noopener noreferrer">bluwaterdogz.github.io</a></footer></div>);
