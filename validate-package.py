"""Validate the Windows addon in an isolated temporary directory."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

root = Path(__file__).resolve().parent
archive = Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'artifacts/jelly2anki.ankiaddon'
try:
    urllib.request.urlopen('http://127.0.0.1:3000/api/health', timeout=1)
except OSError:
    pass
else:
    raise SystemExit('Port 3000 already in use; stop the backend first.')

with tempfile.TemporaryDirectory(prefix='j2-validation-') as folder:
    target = Path(folder)
    with zipfile.ZipFile(archive) as package:
        package.extractall(target)
    env = os.environ.copy()
    env['PATH'] = os.path.join(os.environ['SystemRoot'], 'System32')
    process = subprocess.Popen([str(target / 'JellyfinMinerGUI.exe'), '--smoke-test'], env=env,
                               creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        for _ in range(45):
            if process.poll() is not None:
                raise RuntimeError(f'GUI exited early: {process.returncode}')
            try:
                with urllib.request.urlopen('http://127.0.0.1:3000/api/health', timeout=1) as response:
                    if b'"ok"' in response.read():
                        break
            except OSError:
                time.sleep(1)
        else:
            raise RuntimeError('Health check timed out')
        print('Extracted addon: backend health OK without system Node or FFmpeg in PATH')
        process.wait(timeout=45)
        if process.returncode:
            raise RuntimeError(f'GUI exit code: {process.returncode}')
        try:
            urllib.request.urlopen('http://127.0.0.1:3000/api/health', timeout=1)
        except OSError:
            print('GUI exited and backend port closed')
        else:
            raise RuntimeError('Backend still running after GUI exit')
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)
