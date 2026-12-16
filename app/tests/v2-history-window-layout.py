"""Owned offline headless Edge fixture only. Never launches PromptShot."""
from pathlib import Path
import html, json, re, subprocess, tempfile
root = Path(__file__).resolve().parents[2]
out = root / 'tests/out/v2-history-window/layout'
edge = Path('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
results = []
for theme in ('light', 'dark'):
    with tempfile.TemporaryDirectory(prefix='edge-', dir=out) as profile:
        args = [str(edge), '--headless=new', '--no-first-run', '--disable-background-networking',
                '--disable-component-update', '--disable-sync', '--disable-extensions',
                '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>',
                '--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1',
                '--window-size=1064,779', '--allow-file-access-from-files',
                '--user-data-dir='+profile, '--virtual-time-budget=3000', '--dump-dom',
                (out/'fixture.html').as_uri()+'?theme='+theme]
        run = subprocess.run(args, capture_output=True, timeout=45)
        text = run.stdout.decode('utf-8', errors='replace')
        (out/(theme+'-dom.html')).write_text(text, encoding='utf-8')
        (out/(theme+'-stderr.log')).write_bytes(run.stderr)
        match = re.search(r'<pre id="result">(.*?)</pre>', text, re.S)
        if not match: raise RuntimeError('No layout result for '+theme)
        result = json.loads(html.unescape(match.group(1)))
        result['theme'] = theme
        results.append(result)
(out/'results.json').write_text(json.dumps(results, indent=2), encoding='utf-8')
print(json.dumps(results, indent=2))
assert all(not r['failures'] for r in results), 'layout failures'
assert all(c['width']==1040 and c['height']==640 for r in results for c in r['cases']), 'wrong client viewport'
