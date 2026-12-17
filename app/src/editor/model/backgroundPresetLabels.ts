import {BACKGROUND_PRESETS,type BackgroundPresetId} from './backgroundPresets';
/** Noms affichés (français) : les identifiants (backgroundPresets) sont enregistrés et ne changent jamais. */
export const BACKGROUND_PRESET_LABELS:Record<BackgroundPresetId,string>={
 tide:'Marée',signal:'Signal',ember:'Corail',dawn:'Aurore',lagoon:'Lagon',iris:'Iris',flare:'Éclat',mint:'Menthe',graphite:'Graphite',paper:'Papier',
 noir:'Noir','nuit-bleue':'Nuit bleue','nuit-rose':'Nuit rose',braise:'Braise',glacier:'Glacier',aube:'Crépuscule',citron:'Citron',ocean:'Océan',prisme:'Prisme',halo:'Halo',
};
/** Pastille CSS d'un préréglage (aperçu, jamais utilisée pour le rendu exporté). */
export function backgroundSwatch(id:BackgroundPresetId):string {
 const d=BACKGROUND_PRESETS[id];
 if(d.kind==='solid')return d.color;
 if(d.kind==='radial')return `radial-gradient(120% 90% at ${d.x*100}% ${d.y*100}%, ${d.color} 0%, transparent 60%), #0C0C0F`;
 return `linear-gradient(135deg, ${d.stops.map((s,i)=>`${s} ${i*100/(d.stops.length-1)}%`).join(', ')})`;
}
