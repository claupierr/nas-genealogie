// Frise de la période : années ↔ places sur la piste, étendue de la barre, période choisie dedans.
// Barre et période : { de, a }, des années, ou null pour « aucune limite ». Une borne de la période posée au bout de la piste limite à ce bout, sauf si
// la barre n'a elle-même pas de limite de ce côté : les personnes plus anciennes que la piste sont alors comprises.
export const PAS_BARRE = 50;
const limiter = (v, min, max) => Math.max(min, Math.min(max, v));

// Années de la piste : { min, max, libre: { de, a } } (pas de limite de ce côté). ancienne : première année proposée ; derniere : cette année.
export function lireEchelle(barre, { ancienne, derniere }) {
  const min = barre.de ?? ancienne;
  return { min, max: Math.max(min + 1, barre.a ?? derniere), libre: { de: barre.de === null, a: barre.a === null } };
}

// Première année proposée, ronde. Quelques personnes peuvent être plus anciennes (`debut` : consultation.annees).
export const premiereRonde = (debut, derniere) => Math.floor(Math.min(debut, derniere - 1) / PAS_BARRE) * PAS_BARRE;

// Choix des deux menus : [[année ou null, texte], …]. Chacun s'arrête avant l'autre.
export function choixBarre(barre, { ancienne, derniere }) {
  const rondes = [];
  for (let a = ancienne + PAS_BARRE; a < derniere; a += PAS_BARRE) rondes.push([a, String(a)]);
  return { de: [[null, `${ancienne} (tout)`], ...rondes.filter(([a]) => a < (barre.a ?? derniere))],
    a: [...rondes.filter(([a]) => a > (barre.de ?? ancienne)), [null, 'Aujourd’hui']] };
}

// Années montrées par les deux poignées.
export function etendue({ de, a }, { min, max }) {
  const debut = limiter(de ?? min, min, max);
  return [debut, limiter(a ?? max, debut, max)];
}

export const part = (annee, { min, max }) => limiter((annee - min) / (max - min), 0, 1);

const enPeriode = (debut, fin, { min, max, libre }) => ({ de: debut === min && libre.de ? null : debut, a: fin === max && libre.a ? null : fin });

// La part de la période qui tient dans la barre ; toute la barre s'il n'en reste rien.
export function restreindre({ de, a }, echelle) {
  const { min, max, libre } = echelle, debut = libre.de ? de : Math.max(de ?? min, min), fin = libre.a ? a : Math.min(a ?? max, max);
  return debut !== null && fin !== null && debut > fin ? enPeriode(min, max, echelle) : { de: debut, a: fin };
}

// Période après un déplacement de `ecart` années. partie : 'de', 'a' (l'autre borne arrête), ou 'plage' (la durée est gardée).
export function deplacer(partie, periode, ecart, echelle) {
  const { min, max } = echelle;
  let [debut, fin] = etendue(periode, echelle);
  if (partie === 'de') debut = limiter(debut + ecart, min, fin);
  else if (partie === 'a') fin = limiter(fin + ecart, debut, max);
  else {
    const pas = limiter(ecart, min - debut, max - fin);
    [debut, fin] = [debut + pas, fin + pas];
  }
  return enPeriode(debut, fin, echelle);
}

// Année écrite dans un champ (null : effacée), ramenée dans la barre ; si les bornes se croisent, l'autre suit.
export function ecrire(partie, annee, periode, echelle) {
  const { min, max, libre } = echelle, lue = annee === null ? null : limiter(annee, libre.de ? 0 : min, libre.a ? 2100 : max);
  const p = { ...periode, [partie]: lue };
  if (p.de !== null && p.a !== null && p.de > p.a) p[partie === 'de' ? 'a' : 'de'] = lue;
  return restreindre(p, echelle);
}

// Partie sous le doigt. Les poignées sont à l'extérieur de la plage ; `marge` : pixels de la plage qui leur reviennent encore, sans en
// prendre plus d'un tiers chacune : une plage courte se saisit toujours.
export function viser(x, debut, fin, marge) {
  const m = Math.min(marge, (fin - debut) / 3);
  if (x < debut + m) return 'de';
  return x > fin - m ? 'a' : 'plage';
}

export function libelle({ de, a }) {
  if (de === null && a === null) return 'Toutes les années';
  if (de === null) return `Jusqu’à ${a}`;
  if (a === null) return `Depuis ${de}`;
  return de === a ? String(de) : `${de} – ${a}`;
}
