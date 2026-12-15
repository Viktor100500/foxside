import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT=Path(__file__).resolve().parents[1]

class FoxsideTests(unittest.TestCase):
    def test_build(self):
        with tempfile.TemporaryDirectory() as cwd:
            cmd=[sys.executable,str(ROOT/'setup.py'),'--build']
            subprocess.run(cmd,cwd=cwd,check=True,capture_output=True)
            path=Path(cwd)/'Foxside-Firefox.zip'
            original=path.read_bytes()
            subprocess.run(cmd,cwd=cwd,check=True,capture_output=True)
            self.assertEqual(path.read_bytes(),original)
            with zipfile.ZipFile(path) as archive:
                sources={p.name:p.read_bytes() for p in (ROOT/'extension').iterdir()
                         if p.is_file() and p.suffix in {'.js','.css','.html','.svg','.json'}}
                self.assertEqual({k:archive.read(k) for k in archive.namelist()},sources)
                addon=json.loads(archive.read('manifest.json'))
                self.assertEqual(addon['incognito'],'not_allowed')
                self.assertIn(addon['browser_specific_settings']['gecko']['id'],
                              (ROOT/'host/relay.py').read_text())

    def test_mcp_without_browser(self):
        calls=[('initialize',{}),('tools/list',{}),('tools/call',{'name':'firefox','arguments':{'action':'unsupported'}})]
        lines=''.join(json.dumps(dict(jsonrpc='2.0',method=m,params=p,id=i))+'\n'
                      for i,(m,p) in enumerate(calls))
        reply=subprocess.run([sys.executable,'-I',str(ROOT/'host/mcp.py')],input=lines,
                             text=True,capture_output=True,check=True,timeout=5)
        hello,tools,error=[json.loads(line)['result'] for line in reply.stdout.splitlines()]
        self.assertEqual(hello['serverInfo']['version'],json.loads((ROOT/'extension/manifest.json').read_text())['version'])
        self.assertEqual(tools['tools'][0]['name'],'firefox')
        self.assertTrue(error['isError'])

if __name__=='__main__':unittest.main()
