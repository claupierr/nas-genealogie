// Frise de la période : années ↔ places sur la piste. `echelle` : [première année, dernière]. Une borne au bout de la piste ne limite
// rien : elle vaut null, et les personnes plus anciennes que l'échelle sont alors comprises.
const limiter = (v, min, max) => Math.max(min, Math.min(max, v));

// Années montrées par les deux poignées, même pour une adresse écrite à la main.
export function etendue({ de, a }, [min, max]) {
  const debut = limiter(de ?? min, min, max);
  return [debut, limiter(a ?? max, debut, max)];
}

export const part = (annee, [min, max]) => limiter((annee - min) / (max - min), 0, 1);

// Période après un déplacement de `ecart` années. partie : 'de', 'a' (l'autre borne arrête), ou 'plage' (la durée est gardée).
export function deplacer(partie, periode, ecart, echelle) {
  const [min, max] = echelle;
  let [debut, fin] = etendue(periode, echelle);
  if (partie === 'de') debut = limiter(debut + ecart, min, fin);
  else if (partie === 'a') fin = limiter(fin + ecart, debut, max);
  else {
    const pas = limiter(ecart, min - debut, max - fin);
    [debut, fin] = [debut + pas, fin + pas];
  }
  return { de: debut === min ? null : debut, a: fin === max ? null : fin };
}

// Année écrite dans un champ : si les bornes se croisent, l'autre suit.
export function ecrire(partie, annee, periode) {
  const p = { ...periode, [partie]: annee };
  if (p.de !== null && p.a !== null && p.de > p.a) p[partie === 'de' ? 'a' : 'de'] = annee;
  return p;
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
