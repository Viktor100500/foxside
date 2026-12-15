#!/usr/bin/python3 -I
"""Flatpak side. Forward only this extension's native messaging stream."""
import os
import socket
import sys
import threading

if len(sys.argv)!=3 or sys.argv[2]!="foxside-codex@local.invalid":
    sys.exit("Wrong extension")
s=socket.socket(socket.AF_UNIX)
s.connect(os.path.join(os.environ["XDG_RUNTIME_DIR"],"app/org.mozilla.firefox/foxside.sock"))

def send():
    try:
        while b:=os.read(0,65536):
            s.sendall(b)
    finally:
        try: s.shutdown(socket.SHUT_WR)
        except OSError: pass

threading.Thread(target=send,daemon=True).start()
while b:=s.recv(65536):
    v=memoryview(b)
    while v: v=v[os.write(1,v):]
