"""Reuse exact source-boundary witness, never execute/write its old leaf."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'tests/out/v3-horizontal-integration'
old=(ROOT/'tests/out/v3-integrated-01/boundary.py').read_text(encoding='utf-8')
text=old.replace("ROOT=Path(__file__).resolve().parents[3]",f"ROOT=Path({str(ROOT)!r})")
text=text.replace("OUT=Path(__file__).resolve().parent",f"OUT=Path({str(OUT)!r})")
text=text.replace('struct Vertical;', 'struct Manual;\n#[derive(Clone,Copy,Debug,PartialEq)] enum ScrollAxis {Vertical,Horizontal}')
text=text.replace('rect:Rect{x:0,y:0,w:100,h:100},monitor:', 'rect:Rect{x:0,y:0,w:100,h:100},axis:ScrollAxis::Horizontal,monitor:')
text=text.replace('Rect{x:0,y:0,w:100,h:100})', 'Rect{x:0,y:0,w:100,h:100},ScrollAxis::Horizontal)')
text=text.replace("'''+start+'\\n'+cancel", "pub(super) fn axis(a:&AppHandle)->ScrollAxis{a.st.scroll.lock().unwrap().as_ref().unwrap().axis}\n'''+start+'\\n'+cancel")
text=text.replace('// Same admission predicate as begin:', '// Same admission predicate as begin:')
text=text.replace('assert!(scroll_capture::start(&a,&w,"2".into(),0,Rect{x:0,y:0,w:100,h:100},ScrollAxis::Horizontal).is_ok());','assert!(scroll_capture::start(&a,&w,"2".into(),0,Rect{x:0,y:0,w:100,h:100},ScrollAxis::Horizontal).is_ok());assert_eq!(scroll_capture::axis(&a),ScrollAxis::Horizontal);')
# New witness and executable live exclusively beneath this mission's evidence.
(OUT/'effective-boundary.py').write_text(text,encoding='utf-8')
exec(compile(text,str(OUT/'effective-boundary.py'),'exec'),{'__file__':str(OUT/'effective-boundary.py'),'__name__':'__main__'})
