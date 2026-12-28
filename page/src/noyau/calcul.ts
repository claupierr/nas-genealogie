// Petits calculs communs.
export const limiter = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

// Taille dont la surface suit un nombre : `min` pour 0, `max` pour le plus grand. `max` ne descend pas sous `min`.
export const taille = ([min, max]: number[], n: number, plusGrand: number) => min + (Math.max(min, max) - min) * Math.sqrt(n / plusGrand);
