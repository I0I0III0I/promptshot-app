"""Offline tests only: no Win32 imports, app or desktop."""
import json
import tempfile
import unittest
from pathlib import Path
from export_fixture import write_fixture, inspect_png

class ExportFixtureTests(unittest.TestCase):
    def test_reusable_project_contains_all_original_formats_and_physical_crop(self):
        root=Path(__file__).resolve().parent/'out'/'export-fixture-tests'
        root.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=root) as directory:
            path,oracle=write_fixture(Path(directory))
            file=json.loads(path.read_text(encoding='utf-8'))
            self.assertEqual(file['version'],1)
            self.assertEqual(oracle['size'],[624,164])
            self.assertEqual(len(file['document']['sources']),2)
            self.assertIn('image/jpeg',file['document']['sources'][0]['ref'])
            self.assertIn('image/webp',file['document']['sources'][1]['ref'])
            self.assertEqual([a['type'] for a in file['document']['annotations']],['text','blur','pixelate','blur','rectFill'])
    def test_inspector_checks_real_png_pixels_chunks_and_hidden_rgb(self):
        from PIL import Image,PngImagePlugin
        import io
        im=Image.new('RGBA',(2,1),(1,2,3,255));stream=io.BytesIO();im.save(stream,format='PNG')
        result=inspect_png(stream.getvalue())
        self.assertEqual(result.size,(2,1))
        info=PngImagePlugin.PngInfo();info.add_text('original','SYNTH SECRET')
        stream=io.BytesIO();im.save(stream,format='PNG',pnginfo=info)
        with self.assertRaises(AssertionError):inspect_png(stream.getvalue())
        im.putpixel((0,0),(1,2,3,0));stream=io.BytesIO();im.save(stream,format='PNG')
        with self.assertRaises(AssertionError):inspect_png(stream.getvalue())

if __name__=='__main__':unittest.main()
