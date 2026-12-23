"""Exercise the installer against the built archive without Anki."""
import hashlib
import importlib.util
import json
from pathlib import Path
import queue
import sys
import tempfile
import threading
import types

root = Path(__file__).resolve().parent
qt = types.ModuleType('aqt.qt')
for name in ('QDialog', 'QVBoxLayout', 'QLabel', 'QProgressBar', 'QPushButton', 'QTimer'):
    setattr(qt, name, type(name, (), {}))
sys.modules['aqt.qt'] = qt
spec = importlib.util.spec_from_file_location('installer', root / 'anki-addon/backend_installer.py')
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)
archive = root / 'artifacts/jelly2anki-backend-windows-x64.zip'
with archive.open('rb') as stream:
    digest = hashlib.file_digest(stream, 'sha256').hexdigest()
with tempfile.TemporaryDirectory(prefix='j2-installer-test-') as temp:
    temp = Path(temp)
    installer.ROOT = temp / 'installed'
    installer.SPEC = temp / 'spec.json'
    installer.SPEC.write_text(json.dumps({'version': 'test', 'sha256': digest, 'url': archive.as_uri()}))
    events = queue.Queue()
    installer.install_backend(events, threading.Event())
    results = []
    while not events.empty():
        results.append(events.get())
    if not results or results[-1][0] != 'done':
        raise RuntimeError(results[-1] if results else 'No installer result')
    assert installer.installed_backend() is not None
    print('Download, SHA256, extraction and installed detection: OK')
    installer.SPEC.write_text(json.dumps({'version': 'bad', 'sha256': '0' * 64, 'url': archive.as_uri()}))
    installer.install_backend(events, threading.Event())
    results = []
    while not events.empty():
        results.append(events.get())
    assert results[-1][0] == 'error' and installer.installed_backend() is None
    print('Invalid SHA256 rejected: OK')
