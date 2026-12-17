import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Badge,Button,Icon,IconButton,PanelSection,Segmented,Skeleton,Toggle,GooeyScroll} from '../ds/components';
import {readQrFinalDocument,type QrResult} from './qr';
import './recognition.css';
import {localOcrCapabilities,recognizeFinalDocument,type OcrBox,type OcrCapabilities,type OcrLanguage,type OcrResult} from './ocr';
import type {EditorDocument} from './model/types';
import type {OcrLanguageSetting} from '../settings/model';
export interface RecognitionSnapshot {doc:EditorDocument;source:CanvasImageSource;colors:{light:string;dark:string};sources:ReadonlyMap<string,CanvasImageSource>}
export interface FrozenRecognitionSnapshot {capabilities:()=>Promise<OcrCapabilities>;recognize:(language:OcrLanguage)=>Promise<OcrResult>}
type Snapshot=RecognitionSnapshot|FrozenRecognitionSnapshot;
type Outcome<T>={snapshot:Snapshot;language:OcrLanguage;value?:T;error?:string;regions?:OcrRegions};
/** Zones de texte reconnues (E15), en pixels de l'image reconnue de taille w × h. */
export interface OcrRegions {w:number;h:number;boxes:readonly OcrBox[]}
/** Preferred order: the first locally installed language is recognized automatically. */
const PREFERRED:readonly OcrLanguage[]=['fr-FR','en-US'];
const LABEL:Record<OcrLanguage,string>={'fr-FR':'Français','en-US':'Anglais'};
const COPY_CONFIRM_MS=2000;
/** Never stringify native errors: only controlled, human messages, never request/payload data. */
function failure(error:unknown):string {
 const code=(error as {code?:string})?.code;
 if(code==='busy')return 'La reconnaissance est déjà occupée. Réessayez dans un instant.';
 if(code==='language_unavailable')return 'Cette langue n’est pas installée sur cette machine.';
 if(code==='non_opaque'||error instanceof Error&&/opaque/i.test(error.message))return 'L’image doit être entièrement opaque. Ajoutez un fond puis réessayez.';
 if(code==='invalid_pixels'||error instanceof Error&&/dimensions/i.test(error.message))return 'Image trop grande pour la reconnaissance.';
 return 'Reconnaissance impossible.';
}
/** `preferredLanguage` comes from Réglages > Reconnaissance de texte: « auto » keeps the
 * first installed language (French first); an explicit language is always requested as is. */
export function RecognitionPanel({snapshot,onClose,preferredLanguage='auto',onRegions}: {snapshot:Snapshot;onClose:()=>void;preferredLanguage?:OcrLanguageSetting;onRegions?:(regions:OcrRegions|null)=>void}) {
 const frozen='recognize' in snapshot;
 const [chosen,setChosen]=useState<OcrLanguage>();
 const [capabilities,setCapabilities]=useState<OcrCapabilities>();
 const [checking,setChecking]=useState(true),[capError,setCapError]=useState('');
 // Explicit choice wins; otherwise the first preferred language actually installed.
 const language=chosen??(preferredLanguage!=='auto'&&capabilities?preferredLanguage:PREFERRED.find(l=>capabilities?.available_languages.includes(l)));
 const available=!!language&&!!capabilities?.available_languages.includes(language);
 const [outcome,setOutcome]=useState<Outcome<string>>();
 const [qrOutcome,setQrOutcome]=useState<Outcome<QrResult>>();
 const [keepLines,setKeepLines]=useState(true),[copyStatus,setCopyStatus]=useState(''),[copyError,setCopyError]=useState('');
 const [copyBusy,setCopyBusy]=useState(false);const copying=useRef(false),copyTimer=useRef<ReturnType<typeof setTimeout>>();
 const [busy,setBusy]=useState<'ocr'|'qr'>();
 const [retry,setRetry]=useState(0);
 // One local job at a time (capabilities, OCR or QR). The lock is owned by a token so
 // an obsolete job finishing late can never unlock the job that replaced it.
 const running=useRef<object|null>(null),mounted=useRef(false),epoch=useRef(0),capEpoch=useRef(0);
 // Automatic work already started for the current document/language pair.
 const attempted=useRef({ocr:false,qr:false});
 const current=useRef({snapshot,language});current.current={snapshot,language};
 const panel=useRef<HTMLElement>(null);
 const check=async()=>{
  if(running.current)return;
  const ticket=++capEpoch.current,token={};
  const valid=()=>mounted.current&&capEpoch.current===ticket;
  running.current=token;setCapabilities(undefined);setChecking(true);setCapError('');
  try{const caps=await ('capabilities' in snapshot?snapshot.capabilities():localOcrCapabilities());if(valid())setCapabilities(caps);}
  catch(error){if(valid())setCapError(failure(error));}
  finally{if(running.current===token)running.current=null;if(valid())setChecking(false);}
 };
 // A restarted effect owns a new discovery; old replies/finalizers cannot publish
 // availability or unlock its in-flight request (including StrictMode replay).
 useEffect(()=>{mounted.current=true;attempted.current={ocr:false,qr:false};void check();return ()=>{mounted.current=false;epoch.current++;capEpoch.current++;running.current=null;clearTimeout(copyTimer.current);};},[]);
 useLayoutEffect(()=>{panel.current?.focus();},[]);
 // Identity changes invalidate even an edit followed by Undo to the same model object,
 // and re-arm automatic recognition for the new document/language pair.
 useLayoutEffect(()=>{epoch.current++;attempted.current={ocr:false,qr:false};setOutcome(undefined);setQrOutcome(undefined);setCopyStatus('');setCopyError('');},[snapshot,language]);
 const job=(held:Snapshot,lang:OcrLanguage)=>{
  const ticket=epoch.current,token={};
  running.current=token;
  return {token,valid:()=>mounted.current&&epoch.current===ticket&&current.current.snapshot===held&&current.current.language===lang};
 };
 const recognize=async(held:Snapshot,lang:OcrLanguage)=>{
  const {token,valid}=job(held,lang);
  setBusy('ocr');setOutcome(undefined);setCopyStatus('');setCopyError('');
  try{
   await document.fonts?.ready;
   if(!valid())return;
   const result='recognize' in held?await held.recognize(lang):await recognizeFinalDocument(held.doc,held.source,held.colors,ref=>held.sources.get(ref),lang);
   if(result.language!==lang)throw new Error('Résultat étranger');
   const regions=result.boxes&&result.w&&result.h?{w:result.w,h:result.h,boxes:result.boxes.filter(b=>b[2]>0&&b[3]>0)}:undefined;
   if(valid())setOutcome({snapshot:held,language:lang,value:result.text,regions});
  }catch(error){if(valid())setOutcome({snapshot:held,language:lang,error:failure(error)});}
  finally{if(running.current===token)running.current=null;if(mounted.current)setBusy(undefined);}
 };
 const readQr=async(held:RecognitionSnapshot,lang:OcrLanguage)=>{
  const {token,valid}=job(held,lang);
  setBusy('qr');setQrOutcome(undefined);
  try{
   await document.fonts?.ready;if(!valid())return;
   const result=await readQrFinalDocument(held.doc,held.source,held.colors,ref=>held.sources.get(ref));
   if(valid())setQrOutcome({snapshot:held,language:lang,value:result});
  }catch{if(valid())setQrOutcome({snapshot:held,language:lang,error:'Lecture du QR code impossible.'});}
  finally{if(running.current===token)running.current=null;if(mounted.current)setBusy(undefined);}
 };
 // Automatic pipeline: capabilities, then OCR in the chosen language, then (editor
 // documents only) the QR code. Sequential, never parallel; failures are not retried
 // until the user asks. Re-runs whenever a job ends, so a document or language change
 // made during an obsolete job starts as soon as that job releases the lock.
 useEffect(()=>{
  if(!mounted.current||checking||running.current||!language||!available)return;
  const step=attempted.current;
  if(!step.ocr){step.ocr=true;void recognize(snapshot,language);return;}
  if(!step.qr&&!('recognize' in snapshot)){step.qr=true;void readQr(snapshot,language);}
 },[snapshot,language,available,checking,busy,retry]);
 // This browser text API is the only clipboard boundary. No native image command,
 // execCommand fallback, automatic copy, rich HTML, persistence or payload logs.
 const copy=async(text:string,status:string)=>{
  if(copying.current)return;
  const ticket=epoch.current,held=snapshot,lang=language;
  const valid=()=>mounted.current&&epoch.current===ticket&&current.current.snapshot===held&&current.current.language===lang;
  copying.current=true;setCopyBusy(true);setCopyStatus('');setCopyError('');clearTimeout(copyTimer.current);
  try{
   await navigator.clipboard.writeText(text);
   if(valid()){setCopyStatus(status);copyTimer.current=setTimeout(()=>{if(mounted.current)setCopyStatus('');},COPY_CONFIRM_MS);}
  }
  catch{if(valid())setCopyError('Copie impossible : presse-papiers indisponible.');}
  finally{copying.current=false;if(mounted.current)setCopyBusy(false);}
 };
 const retryOcr=()=>{attempted.current.ocr=false;setRetry(n=>n+1);};
 const retryQr=()=>{attempted.current.qr=false;setRetry(n=>n+1);};
 const visibleQr=qrOutcome?.snapshot===snapshot&&qrOutcome.language===language?qrOutcome:undefined;
 const qr=visibleQr?.value;
 const qrText=qr?.kind==='text'?qr.text:qr?.kind==='binary'?Array.from(qr.bytes,b=>b.toString(16).padStart(2,'0')).join(' '):undefined;
 const qrLink=qr?.kind==='text'&&/^https?:\/\/\S+$/i.test(qr.text.trim());
 const visible=outcome?.snapshot===snapshot&&outcome.language===language?outcome:undefined;
 // Surlignage des zones reconnues sur l'image, tant que ce résultat est affiché.
 const regions=visible?.regions;
 const notify=useRef(onRegions);notify.current=onRegions;
 useEffect(()=>{notify.current?.(regions??null);},[regions]);
 useEffect(()=>()=>notify.current?.(null),[]);
 const lines=visible?.value?visible.value.split(/\r?\n/).filter(line=>line.trim()).length:0;
 const pending=checking||(!capError&&available&&!visible);
 const noLanguage=!checking&&!capError&&!!capabilities&&!language;
 return <aside ref={panel} tabIndex={-1} aria-label="Reconnaissance locale" className="ps-panel ed-panel ed-recognition" style={frozen?{position:'absolute',right:0,top:0,bottom:0,width:380,maxWidth:'100%',userSelect:'text'}:undefined} onKeyDown={event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}
 }}>
  <header className="ed-recognition-head">
   <Icon name="ocr"/>
   <h2 className="ed-recognition-title">Texte reconnu</h2>
   <div className="ed-recognition-meta">{language&&<Badge>{LABEL[language]}</Badge>}<Badge>100 % local</Badge></div>
   <IconButton className="ed-recognition-close" icon="close" size="sm" label="Fermer la reconnaissance" onClick={onClose}/>
  </header>
  <GooeyScroll className="ed-panel-scroll" ariaLabel="Propriétés de reconnaissance">
   <PanelSection title={lines?`Texte · ${lines} ligne${lines>1?'s':''}`:'Texte'}>
    {pending&&<div className="ed-recognition-pending">
     <p role="status" className="t-sm t-3">Reconnaissance…</p>
     <Skeleton width="92%"/><Skeleton width="76%"/><Skeleton width="58%"/>
    </div>}
    {capError&&<div className="ed-recognition-error"><p role="alert" className="t-sm">{capError}</p><Button size="sm" variant="ghost" onClick={()=>void check()}>Réessayer</Button></div>}
    {noLanguage&&<div className="ed-recognition-error"><p role="status" className="t-sm">Aucune langue de reconnaissance n’est installée sur cette machine.</p><Button size="sm" variant="ghost" onClick={()=>void check()}>Réessayer</Button></div>}
    {!checking&&language&&capabilities&&!available&&<p role="status" className="t-sm">{LABEL[language]} n’est pas installé sur cette machine.</p>}
    {visible?.error&&<div className="ed-recognition-error"><p role="alert" className="t-sm">{visible.error}</p><Button size="sm" variant="ghost" disabled={!!busy} onClick={retryOcr}>Réessayer</Button></div>}
    {visible?.value&&<GooeyScroll className="ed-recognition-scroll" ariaLabel="Défilement du texte reconnu"><pre tabIndex={0} aria-label="Texte reconnu" className="t-mono ed-recognition-value">{visible.value}</pre></GooeyScroll>}
    {visible?.value===''&&<p role="status" className="t-sm t-3">Aucun texte reconnu.</p>}
    <div className="ed-recognition-row"><span className="t-sm t-2">Conserver les sauts de ligne</span><Toggle label="Conserver les sauts de ligne" checked={keepLines} onChange={value=>{setKeepLines(value);setCopyStatus('');}}/></div>
    {capabilities&&language&&<div className="ed-recognition-row"><span className="t-sm t-2">Langue</span><Segmented<OcrLanguage> ariaLabel="Langue de reconnaissance" value={language} onChange={setChosen} options={[{value:'fr-FR',label:'Français'},{value:'en-US',label:'Anglais'}]}/></div>}
    <Button variant="primary" icon={copyStatus==='Texte copié'?'check':'copy'} className="ed-recognition-wide" disabled={!visible?.value||copyBusy} onClick={()=>visible?.value&&void copy(keepLines?visible.value:visible.value.replace(/\r?\n/g,' '),'Texte copié')}>Copier le texte</Button>
    {copyStatus&&<p role="status" className="t-sm t-2 ed-recognition-note"><Icon name="check" size={14}/>{copyStatus}</p>}
    {copyError&&<p role="alert" className="t-sm">{copyError}</p>}
    {busy==='qr'&&!visibleQr&&<p className="t-sm t-3 ed-recognition-note"><Icon name="qr" size={14}/>Recherche de QR code…</p>}
    {qr?.kind==='absent'&&<p className="t-sm t-3 ed-recognition-note"><Icon name="qr" size={14}/>Aucun QR code</p>}
    {visibleQr?.error&&<div className="ed-recognition-error"><p role="alert" className="t-sm t-3">{visibleQr.error}</p><Button size="sm" variant="ghost" disabled={!!busy} onClick={retryQr}>Réessayer</Button></div>}
   </PanelSection>
   {qrText!==undefined&&<PanelSection title="QR code" aside={qr?.kind==='binary'?<span className="t-sm t-3">Binaire · {qr.bytes.length} octets</span>:undefined}>
    <GooeyScroll className="ed-recognition-scroll" ariaLabel="Défilement du contenu QR"><pre tabIndex={0} aria-label="Contenu QR" className="t-mono ed-recognition-value">{qrText}</pre></GooeyScroll>
    <Button icon="copy" className="ed-recognition-wide" disabled={copyBusy} onClick={()=>void copy(qrText,qrLink?'Lien copié':'Contenu QR copié')}>{qr?.kind==='binary'?'Copier les octets (hex)':qrLink?'Copier le lien':'Copier le contenu'}</Button>
   </PanelSection>}
  </GooeyScroll>
  <footer className="ed-recognition-foot t-sm t-3"><Icon name="info" size={14}/><span>Reconnaissance locale sur cette machine. Aucun envoi réseau.</span></footer>
 </aside>;
}
