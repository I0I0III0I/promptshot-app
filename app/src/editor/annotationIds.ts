/** Identifiants des annotations créées dans cette fenêtre (horodatage + compteur de session). */
let seq = 0;
export const newId = () => `a${Date.now().toString(36)}${(seq++).toString(36)}`;
/** Valeur courante du compteur (graine de pixellisation d'un nouveau tracé). */
export const currentSeq = () => seq;
