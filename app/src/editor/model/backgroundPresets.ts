/** Exact local reference definitions from prototype_template.html BG.
 * Stable IDs, never array indexes; Noir is intentionally a solid reference. */
type Definition = {readonly kind:'linear';readonly stops:readonly string[]} | {readonly kind:'radial';readonly color:string;readonly x:number;readonly y:number} | {readonly kind:'solid';readonly color:string};
export const BACKGROUND_PRESETS = {
 tide:{kind:'linear',stops:['#3D7BFF','#8B6CFF']},
 signal:{kind:'radial',color:'#C8FF4D',x:.15,y:0},
 ember:{kind:'linear',stops:['#FF8A3D','#FF5EA8']},
 dawn:{kind:'linear',stops:['#FFD43B','#FF8A3D']},
 lagoon:{kind:'linear',stops:['#3DDCFF','#3D7BFF']},
 iris:{kind:'linear',stops:['#8B6CFF','#FF5EA8']},
 flare:{kind:'linear',stops:['#FF4B3E','#FF8A3D']},
 mint:{kind:'linear',stops:['#C8FF4D','#3DDCFF']},
 graphite:{kind:'linear',stops:['#26262C','#08080A']},
 paper:{kind:'linear',stops:['#FAFAFA','#DCDCE0']},
 noir:{kind:'solid',color:'#050506'},
 'nuit-bleue':{kind:'radial',color:'#3D7BFF',x:.8,y:1},
 'nuit-rose':{kind:'radial',color:'#FF5EA8',x:.2,y:1},
 braise:{kind:'radial',color:'#FF8A3D',x:.9,y:0},
 glacier:{kind:'radial',color:'#3DDCFF',x:0,y:.5},
 aube:{kind:'radial',color:'#8B6CFF',x:.5,y:0},
 citron:{kind:'linear',stops:['#C8FF4D','#FFD43B']},
 ocean:{kind:'linear',stops:['#3D7BFF','#3DDCFF']},
 prisme:{kind:'linear',stops:['#FF5EA8','#8B6CFF','#3D7BFF']},
 halo:{kind:'radial',color:'#FAFAFA',x:.5,y:0},
} as const satisfies Record<string,Definition>;
export type BackgroundPresetId=keyof typeof BACKGROUND_PRESETS;
