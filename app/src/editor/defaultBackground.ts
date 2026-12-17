import {DEFAULT_BACKGROUND} from './BackgroundPanel';
import {backgroundWithMargin} from './model/background';
import {presentationGeometry} from './presentationShadow';
import {backgroundContentSize} from './backgroundContentSize';
import type {Background,EditorDocument} from './model/types';
import type {Settings} from '../settings/model';

/** Réglages > Arrière-plan, appliqué à une NOUVELLE capture uniquement (jamais à un .pshot rouvert,
 * qui garde exactement son propre fond). Undefined = aucun fond, ou fond impossible pour cette taille. */
export function initialBackground(doc:EditorDocument,prefs:Pick<Settings,'defaultBackground'|'defaultBackgroundPadding'>):Background|undefined {
 if(prefs.defaultBackground==='none')return undefined;
 const background=backgroundWithMargin({...DEFAULT_BACKGROUND,fill:{type:'preset',id:prefs.defaultBackground}},prefs.defaultBackgroundPadding);
 try{const {w,h}=backgroundContentSize(doc);presentationGeometry(w,h,background,doc.presentationShadow);}
 catch{return undefined;}
 return background;
}
