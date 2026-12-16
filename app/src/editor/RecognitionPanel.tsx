import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button,PanelSection,Segmented,Toggle,GooeyScroll} from '../ds/components';
import {readQrFinalDocument,type QrResult} from './qr';
import './recognition.css';
import {localOcrCapabilities,recognizeFinalDocument,type OcrCapabilities,type OcrLanguage} from './ocr';
import type {EditorDocument} from './model/types';
export interface RecognitionSnapshot {doc:EditorDocument;source:CanvasImageSource;colors:{light:string;dark:string};sources:ReadonlyMap<string,CanvasImageSource>}
export interface FrozenRecognitionSnapshot {capabilities:()=>Promise<OcrCapabilities>;recognize:(language:OcrLanguage)=>Promise<import('./ocr').OcrResult>}
type Snapshot=RecognitionSnapshot|FrozenRecognitionSnapshot;
type Outcome<T>={snapshot:Snapshot;language:OcrLanguage;value?:T;error?:string};
/** Never stringify native errors: only controlled messages, never request/payload data. */
function failure(error:unknown):string {
 const code=(error as {code?:string})?.code;
 if(code==='busy')return 'Reconnaissance locale occupée. Attendez sa fin puis réessayez.';
 if(code==='language_unavailable')return 'Langue indisponible sur cette machine. Aucune installation automatique.';
 if(code==='non_opaque'||error instanceof Error&&/opaque/i.test(error.message))return 'Une image finale entièrement opaque est nécessaire. La transparence reste inchangée.';
 if(code==='invalid_pixels'||error instanceof Error&&/dimensions/i.test(error.message))return 'Dimensions de reconnaissance dépassées ou pixels invalides. Aucun original de remplacement.';
 if(error instanceof Error&&/Worker QR indisponible/.test(error.message))return 'Worker QR indisponible. Aucun décodage de remplacement.';
 if(error instanceof Error&&/occupé/.test(error.message))return 'Lecteur QR occupé. Attendez sa fin.';
 if(error instanceof Error&&/Délai QR/.test(error.message))return 'Délai QR dépassé. Le worker a été arrêté.';
 return 'Reconnaissance locale impossible. Aucun original de remplacement. Réessayez explicitement.';
}
export function RecognitionPanel({snapshot,onClose}: {snapshot:Snapshot;onClose:()=>void}) {
 const [language,setLanguage]=useState<OcrLanguage>('en-US');
 const [capabilities,setCapabilities]=useState<OcrCapabilities>();
 const [checking,setChecking]=useState(true),[capError,setCapError]=useState('');
 const [outcome,setOutcome]=useState<Outcome<string>>();
 const [qrOutcome,setQrOutcome]=useState<Outcome<QrResult>>();
 const [keepLines,setKeepLines]=useState(true),[copyStatus,setCopyStatus]=useState(''),[copyError,setCopyError]=useState('');
 const [copyBusy,setCopyBusy]=useState(false);const copying=useRef(false);
 const [busy,setBusy]=useState<'ocr'|'qr'>();
 const running=useRef(false),mounted=useRef(false),epoch=useRef(0),capEpoch=useRef(0);
 const current=useRef({snapshot,language});current.current={snapshot,language};
 const panel=useRef<HTMLElement>(null);
 const check=async()=>{
  if(running.current)return;
  const ticket=++capEpoch.current;
  const valid=()=>mounted.current&&capEpoch.current===ticket;
  running.current=true;setCapabilities(undefined);setChecking(true);setCapError('');
  try{const caps=await ('capabilities' in snapshot?snapshot.capabilities():localOcrCapabilities());if(valid())setCapabilities(caps);}
  catch(error){if(valid())setCapError(failure(error));}
  finally{if(valid()){running.current=false;setChecking(false);}}
 };
 // A restarted effect owns a new discovery; old replies/finalizers cannot publish
 // availability or unlock its in-flight request (including StrictMode replay).
 useEffect(()=>{mounted.current=true;void check();return ()=>{mounted.current=false;epoch.current++;capEpoch.current++;running.current=false;};},[]);
 useLayoutEffect(()=>{panel.current?.focus();},[]);
 // Identity changes invalidate even an edit followed by Undo to the same model object.
 useLayoutEffect(()=>{epoch.current++;setOutcome(undefined);setQrOutcome(undefined);setCopyStatus('');setCopyError('');},[snapshot,language]);
 const recognize=async()=>{
  if(running.current||!capabilities?.available_languages.includes(language))return;
  const ticket=++epoch.current,held=snapshot,lang=language;
  const valid=()=>mounted.current&&epoch.current===ticket&&current.current.snapshot===held&&current.current.language===lang;
  running.current=true;setBusy('ocr');setOutcome(undefined);setCopyStatus('');setCopyError('');
  try{
   await document.fonts?.ready;
   if(!valid())return;
   const result='recognize' in held?await held.recognize(lang):await recognizeFinalDocument(held.doc,held.source,held.colors,ref=>held.sources.get(ref),lang);
   if(result.language!==lang)throw new Error('Résultat étranger');
   if(valid())setOutcome({snapshot:held,language:lang,value:result.text});
  }catch(error){if(valid())setOutcome({snapshot:held,language:lang,error:failure(error)});}
  finally{running.current=false;if(mounted.current)setBusy(undefined);}
 };
 const readQr=async()=>{
  if(running.current||'recognize' in snapshot)return;
  const ticket=++epoch.current,held=snapshot,lang=language;
  const valid=()=>mounted.current&&epoch.current===ticket&&current.current.snapshot===held&&current.current.language===lang;
  running.current=true;setBusy('qr');setQrOutcome(undefined);setCopyStatus('');setCopyError('');
  try{
   await document.fonts?.ready;if(!valid())return;
   const result=await readQrFinalDocument(held.doc,held.source,held.colors,ref=>held.sources.get(ref));
   if(valid())setQrOutcome({snapshot:held,language:lang,value:result});
  }catch(error){if(valid())setQrOutcome({snapshot:held,language:lang,error:failure(error)});}
  finally{running.current=false;if(mounted.current)setBusy(undefined);}
 };
 // This browser text API is the only clipboard boundary. No native image command,
 // execCommand fallback, automatic copy, rich HTML, persistence or payload logs.
 const copy=async(text:string,status:string)=>{
  if(copying.current)return;
  const ticket=epoch.current,held=snapshot,lang=language;
  const valid=()=>mounted.current&&epoch.current===ticket&&current.current.snapshot===held&&current.current.language===lang;
  copying.current=true;setCopyBusy(true);setCopyStatus('');setCopyError('');
  try{await navigator.clipboard.writeText(text);if(valid())setCopyStatus(status);}
  catch{if(valid())setCopyError('Copie impossible. Presse-papiers indisponible ou accès refusé. Aucun autre mode de copie utilisé.');}
  finally{copying.current=false;if(mounted.current)setCopyBusy(false);}
 };
 const autoStarted=useRef(false);
 useEffect(()=>{if('recognize' in snapshot&&!checking&&capabilities?.available_languages.includes(language)&&!autoStarted.current){autoStarted.current=true;void recognize();}},[snapshot,checking,capabilities,language]);
 const visibleQr=qrOutcome?.snapshot===snapshot&&qrOutcome.language===language?qrOutcome:undefined;
 const qr=visibleQr?.value;
 const qrText=qr?.kind==='text'?qr.text:qr?.kind==='binary'?Array.from(qr.bytes,b=>b.toString(16).padStart(2,'0')).join(' '):undefined;
 const visible=outcome?.snapshot===snapshot&&outcome.language===language?outcome:undefined;
 const available=capabilities?.available_languages.includes(language);
 // Standalone capture keeps the supplied OCR reference's right-hand 380px
 // panel, not a newly styled modal. Editor placement remains unchanged.
 return <aside ref={panel} tabIndex={-1} aria-label="Reconnaissance locale" className="ps-panel ed-panel" style={'recognize' in snapshot?{position:'absolute',right:0,top:0,bottom:0,width:380,maxWidth:'100%',userSelect:'text'}:undefined} onKeyDown={event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}
 }}>
  <GooeyScroll className="ed-panel-scroll" ariaLabel="Propriétés de reconnaissance"><PanelSection title="Texte reconnu">
   <Button size="sm" variant="ghost" onClick={onClose}>Fermer la reconnaissance</Button>
   <Segmented<OcrLanguage> className="ed-recognition-languages" ariaLabel="Langue OCR" value={language} onChange={setLanguage} options={[{value:'en-US',label:'Anglais · en-US'},{value:'fr-FR',label:'Français · fr-FR'}]}/>
   {checking?<p role="status">Vérification des langues locales…</p>:capError?<p role="alert">{capError}</p>:<p className="t-sm t-3">{available?'Langue disponible localement.':'Langue indisponible sur cette machine.'} Limites OCR : {capabilities?.max_dimension} px/côté, {capabilities?.max_pixels} pixels.</p>}
   <Button size="sm" variant="ghost" disabled={checking||!!busy} onClick={()=>void check()}>Vérifier les langues</Button>
   <Button disabled={checking||!!busy||!available} onClick={()=>void recognize()}>Reconnaître le texte</Button>
   {busy==='ocr'&&<p role="status">Reconnaissance en cours… Les résultats obsolètes seront ignorés.</p>}
   {visible?.error&&<p role="alert">{visible.error}</p>}
   {visible?.value!==undefined&&<GooeyScroll className="ed-recognition-scroll" ariaLabel="Défilement du texte reconnu"><pre tabIndex={0} aria-label="Texte reconnu" className="t-mono ed-recognition-value">{visible.value}</pre></GooeyScroll>}
   {visible?.value===''&&<p role="status">Aucun texte reconnu.</p>}
   <div className="ed-recognition-row"><span className="t-sm">Conserver les sauts de ligne</span><Toggle label="Conserver les sauts de ligne" checked={keepLines} onChange={value=>{setKeepLines(value);setCopyStatus('');}}/></div>
   <Button icon="copy" disabled={!visible?.value||copyBusy} onClick={()=>void copy(keepLines?visible!.value!:visible!.value!.replace(/\r?\n/g,' '),'Texte copié')}>Copier le texte</Button>
  </PanelSection>
  {!('recognize' in snapshot)&&<PanelSection title="QR code">
   <Button variant="secondary" disabled={checking||!!busy} onClick={()=>void readQr()}>Lire le QR code</Button>
   <p className="t-sm t-3">4096 px/côté, 4 Mpx maximum. Contenu inerte : aucun lien n’est ouvert.</p>
   {busy==='qr'&&<p role="status">Lecture QR en cours…</p>}
   {visibleQr?.error&&<p role="alert">{visibleQr.error}</p>}
   {qr?.kind==='absent'&&<p role="status">Aucun QR code détecté.</p>}
   {qr?.kind==='binary'&&<p className="t-sm">QR binaire · {qr.bytes.length} octets · affichage hexadécimal</p>}
   {qrText!==undefined&&<GooeyScroll className="ed-recognition-scroll" ariaLabel="Défilement du contenu QR"><pre tabIndex={0} aria-label="Contenu QR" className="t-mono ed-recognition-value">{qrText}</pre></GooeyScroll>}
   <Button icon="copy" variant="secondary" disabled={qrText===undefined||copyBusy} onClick={()=>qrText!==undefined&&void copy(qrText,'Contenu QR copié')}>{qr?.kind==='binary'?'Copier les octets QR (hex)':'Copier le contenu QR'}</Button>
  </PanelSection>}
  <PanelSection last>
   {copyStatus&&<p role="status">{copyStatus}</p>}{copyError&&<p role="alert">{copyError}</p>}
   {'recognize' in snapshot&&<p className="t-sm t-3">La sélection native figée est conservée. Fermer ou Échap revient à cette zone ; Échap depuis la sélection annule cette session uniquement.</p>}
   <p className="t-sm t-3">Traitement local des pixels finaux recadrés uniquement. Fermer ce panneau ne stoppe pas la reconnaissance Windows déjà lancée ; ses résultats seront ignorés.</p>
  </PanelSection>
 </GooeyScroll></aside>;
}
