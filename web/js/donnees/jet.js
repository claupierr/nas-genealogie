// Couleur d'un nombre : gradient « jet » continu, du bleu foncé au rouge foncé. Ses jaunes et ses cyans se perdraient sur un fond clair, ses bleus sur un
// fond sombre : une couleur trop proche du fond est foncée, ou éclaircie, juste assez pour s'en détacher.
const CONTRASTE = 2, FONDS = { clair: [255, 255, 255], sombre: [30, 32, 36] };  // --surface (css/app.css)
const borner = (v) => Math.max(0, Math.min(1, v));

const luminance = (rvb) => rvb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const LUMINANCES = Object.fromEntries(Object.entries(FONDS).map(([nom, rvb]) => [nom, luminance(rvb.map((v) => v / 255))]));

export function contraste(rvb, sombre) {
  const [a, b] = [luminance(rvb), LUMINANCES[sombre ? 'sombre' : 'clair']].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

// part : de 0 à 1 ; rend [rouge, vert, bleu], de 0 à 1.
export function jet(part, sombre) {
  const brut = [3, 2, 1].map((c) => borner(1.5 - Math.abs(4 * borner(part) - c)));
  if (contraste(brut, sombre) >= CONTRASTE) return brut;
  const vers = sombre ? 1 : 0, melange = (k) => brut.map((v) => v + (vers - v) * k);
  let [trop, assez] = [0, 1];
  for (let i = 0; i < 12; i++) {
    const milieu = (trop + assez) / 2;
    if (contraste(melange(milieu), sombre) >= CONTRASTE) assez = milieu; else trop = milieu;
  }
  return melange(assez);
}

export const enCss = (rvb) => `rgb(${rvb.map((v) => Math.round(v * 255)).join(' ')})`;
