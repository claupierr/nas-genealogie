// Petits calculs communs.
export const limiter = (v, min, max) => Math.max(min, Math.min(max, v));

// Taille dont la surface suit un nombre : `min` pour 0, `max` pour le plus grand. `max` ne descend pas sous `min`.
export const taille = ([min, max], n, plusGrand) => min + (Math.max(min, max) - min) * Math.sqrt(n / plusGrand);
