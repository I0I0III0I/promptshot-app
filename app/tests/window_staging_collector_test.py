"""Offline collector regression tests with private synthetic PNG/staging fixtures."""
import binascii,hashlib,json,struct,sys,tempfile,unittest,zlib
from pathlib import Path
from window_staging_collector import collect
OUT=Path(sys.argv.pop(1)).resolve() if len(sys.argv)>1 else Path(__file__).with_name('out')/'v2-window-terminal-fix'

def write_json(path,data): path.write_text(json.dumps(data),encoding='utf8')
def png():
    def chunk(kind,data): return struct.pack('>I',len(data))+kind+data+struct.pack('>I',binascii.crc32(kind+data)&0xffffffff)
    row=b''.join(bytes(c)*48 for c in [(200,80,24,255),(199,120,40,128),(40,100,199,64),(0,0,0,0)])
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',192,96,8,6,0,0,0))+chunk(b'IDAT',zlib.compress((b'\0'+row)*96))+chunk(b'IEND',b'')
class CollectorTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(dir=OUT/'tmp');self.addCleanup(self.temp.cleanup);self.root=Path(self.temp.name)
        self.stage=self.root/'staging';self.entry=self.stage/'synth';self.entry.mkdir(parents=True)
        self.data=png()
        for name in ['original.png','thumbnail.png']: (self.entry/name).write_bytes(self.data)
        self.record={'mode':'window','captured_at':77,'width':192,'height':96,'thumbnail_width':192,'thumbnail_height':96,'original_bytes':len(self.data),'thumbnail_bytes':len(self.data)}
        write_json(self.entry/'record.json',self.record)
        self.quick=self.root/'quick.json';self.item={'mode':'window','at':77,'w':192,'h':96,'bytes':len(self.data),'id':1};write_json(self.quick,{'items':[self.item]})
        self.manifest=self.root/'freeze.json';bindings={}
        for name in ['quick.rs','history_adapter.rs']:
            p=self.root/name;p.write_text('// SYNTH reviewed source fixture');bindings[str(p)]=hashlib.sha256(p.read_bytes()).hexdigest()
        write_json(self.manifest,bindings);self.output=self.root/'collected'
    def run_collect(self): return collect(self.stage,self.quick,self.manifest,self.output)
    def test_retains_encoded_bytes_exactly_and_labels_staging_not_export(self):
        receipt=self.run_collect();self.assertTrue(receipt['pass']);self.assertIn('not UI export',receipt['source'])
        for name in ['original.png','thumbnail.png']:self.assertEqual((self.output/name).read_bytes(),self.data)
    def test_changed_source_refused_without_output(self):
        (self.root/'quick.rs').write_text('changed');self.assertRaises(ValueError,self.run_collect);self.assertFalse(self.output.exists())
    def test_crc_corruption_refused_without_output(self):
        data=bytearray(self.data);data[-1]^=1;(self.entry/'original.png').write_bytes(data)
        self.assertRaises(AssertionError,self.run_collect);self.assertFalse(self.output.exists())
    def test_wrong_record_length_refused_without_output(self):
        self.record['thumbnail_bytes']+=1;write_json(self.entry/'record.json',self.record)
        self.assertRaises(ValueError,self.run_collect);self.assertFalse(self.output.exists())
    def test_ambiguous_quick_refused(self):
        write_json(self.quick,{'items':[self.item,self.item]});self.assertRaises(ValueError,self.run_collect)
    def test_stale_metadata_refused(self):
        self.item['at']=78;write_json(self.quick,{'items':[self.item]});self.assertRaises(ValueError,self.run_collect)
    def test_ambiguous_staging_refused(self):
        entry=self.stage/'other';entry.mkdir();write_json(entry/'record.json',self.record);self.assertRaises(ValueError,self.run_collect)
    def test_existing_output_is_never_overwritten(self):
        self.output.mkdir();sentinel=self.output/'original.png';sentinel.write_bytes(b'preserved')
        self.assertRaises(FileExistsError,self.run_collect);self.assertEqual(sentinel.read_bytes(),b'preserved')
if __name__=='__main__': unittest.main()
