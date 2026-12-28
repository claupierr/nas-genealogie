// Écran qui n'a pas pu s'afficher : dit quoi faire au lieu de laisser la page vide. Cas le plus courant : l'application a été mise à jour, ou arrêtée, page ouverte.
import { Component } from 'react';
import type { ReactNode } from 'react';
import { Bouton } from './elements.tsx';

export const Echec = () => (
  <main className="carte" role="alert">
    <p>Cet écran n’a pas pu s’afficher. L’application a peut-être été mise à jour ou arrêtée depuis l’ouverture de la page.</p>
    <div className="actions"><Bouton className="plein" onClick={() => location.reload()}>Recharger la page</Bouton></div>
  </main>
);

export class Secours extends Component<{ children: ReactNode }, { echec: boolean }> {
  override state = { echec: false };

  static getDerivedStateFromError() { return { echec: true }; }  // React écrit lui-même l'erreur dans la console

  override render() { return this.state.echec ? <Echec /> : this.props.children; }
}
