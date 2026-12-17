// Rapports destinés aux bancs de test (positions de contrôles, état de l'éditeur, fluidité).
// Actifs sous vitest et dans un build QA (VITE_PROMPTSHOT_QA=1) ; absents du build normal,
// où ils coûtaient un aller-retour IPC et une mesure du DOM à chaque rendu.
export const QA_REPORTS: boolean =
  import.meta.env.MODE === 'test' || import.meta.env.VITE_PROMPTSHOT_QA === '1';
