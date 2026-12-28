// Départ de la page : ce qui vaut pour tous les écrans, puis l'application.
import './css/app.css';
import { createRoot } from 'react-dom/client';
import { suivreNavigateur } from './noyau/adresse.ts';
import { activerOndulations } from './noyau/mouvement.ts';
import { envoyerEnPartant } from './noyau/session.ts';
import { Application } from './pages/Application.tsx';
import { activerReplis } from './rendu/animation.ts';

suivreNavigateur();
envoyerEnPartant();
activerOndulations();
activerReplis();
createRoot(document.getElementById('racine')!).render(<Application />);
