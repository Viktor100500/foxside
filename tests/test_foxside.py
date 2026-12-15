import importlib.util
from unittest.mock import patch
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

class AvailabilityTests(unittest.TestCase):
    def setUp(self):
        spec=importlib.util.spec_from_file_location("foxside_mcp",ROOT/"host/mcp.py")
        self.mcp=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.mcp)
        self.ready={"type":"text","text":json.dumps({"connected":True,"paused":True})}

    def test_status_and_start_when_connected(self):
        with patch.object(self.mcp,"exchange",return_value=self.ready), patch.object(self.mcp,"firefox_running") as running:
            self.assertEqual(self.mcp.run({"action":"start"}),self.ready)
            running.assert_not_called()

    def test_stale_socket_never_starts_browser_on_status(self):
        with patch.object(self.mcp,"exchange",side_effect=ConnectionRefusedError), patch.object(self.mcp,"firefox_running") as running:
            self.assertFalse(json.loads(self.mcp.run({"action":"status"})["text"])["connected"])
            running.assert_not_called()

    def test_start_launches_only_if_needed(self):
        for opened in (True,False):
            with patch.object(self.mcp,"exchange",side_effect=[FileNotFoundError(),self.ready]) as exchange, \
                 patch.object(self.mcp,"firefox_running",return_value=opened), \
                 patch.object(self.mcp.subprocess,"Popen") as launch, patch.object(self.mcp.time,"sleep"):
                self.assertEqual(self.mcp.run({"action":"start"}),self.ready)
                self.assertEqual(launch.call_count,0 if opened else 1)
                self.assertTrue(all(c.args[0]=={"action":"status"} for c in exchange.call_args_list))

    def test_start_rejects_sidebar_and_arguments(self):
        with patch.object(self.mcp,"start_firefox") as start:
            with self.assertRaises(ValueError):
                self.mcp.run({"action":"start","url":"https://example.org"})
            with patch.object(sys,"argv",["mcp.py","--sidebar-run","test"]), self.assertRaises(ValueError):
                self.mcp.run({"action":"start"})
            start.assert_not_called()

    def test_no_page_replay(self):
        with patch.object(self.mcp,"exchange",side_effect=ConnectionResetError) as exchange:
            with self.assertRaises(ConnectionResetError):
                self.mcp.run({"action":"click","tab":23,"ref":"one"})
            exchange.assert_called_once()

if __name__=='__main__':unittest.main()
