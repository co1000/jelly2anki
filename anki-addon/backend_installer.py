"""Download and install the versioned private backend outside Anki."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import queue
import subprocess
import sys
import tempfile
import threading
import traceback
import time
import urllib.request
import zipfile

from aqt.qt import QDialog, QVBoxLayout, QLabel, QProgressBar, QPushButton, QTimer

ROOT = Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'Jelly2Anki' / 'backend'
SPEC = Path(__file__).with_name('backend-release.json')


def installed_backend():
    spec = json.loads(SPEC.read_text(encoding='utf-8-sig'))
    for folder in ROOT.glob(spec['version'] + '*'):
        marker = folder / '.complete'
        exe = folder / 'JellyfinMinerGUI.exe'
        try:
            if exe.is_file() and marker.is_file() and marker.read_text() == spec['sha256']:
                return exe
        except OSError:
            continue
    return None


def install_backend(events, cancelled):
    try:
        spec = json.loads(SPEC.read_text(encoding='utf-8-sig'))
        ROOT.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='install-', dir=ROOT) as temp:
            temp = Path(temp)
            archive = temp / 'backend.zip'
            digest = hashlib.sha256()
            request = urllib.request.Request(spec['url'], headers={'User-Agent': 'Jelly2Anki'})
            with urllib.request.urlopen(request, timeout=30) as response, archive.open('wb') as out:
                total = int(response.headers.get('Content-Length') or 0)
                count = 0
                while True:
                    if cancelled.is_set():
                        raise InterruptedError('Instalación cancelada.')
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
                    digest.update(chunk)
                    count += len(chunk)
                    events.put(('download', min(100, count * 100 // total) if total else 0))
            events.put(('status', 'Verificando descarga...'))
            if digest.hexdigest() != spec['sha256']:
                raise ValueError('La descarga no coincide con la suma SHA256 esperada.')
            # Never rename or remove a directory containing Windows executables.
            stage = ROOT / (spec['version'] + '-' + str(time.time_ns()))
            stage.mkdir()
            with zipfile.ZipFile(archive) as package:
                entries = package.infolist()
                for i, entry in enumerate(entries):
                    path = PurePosixPath(entry.filename.replace('\\', '/'))
                    if path.is_absolute() or '..' in path.parts or any(':' in p for p in path.parts):
                        raise ValueError('Ruta no válida en el paquete.')
                    if cancelled.is_set():
                        raise InterruptedError('Instalación cancelada.')
                    package.extract(entry, stage)
                    events.put(('extract', (i + 1) * 100 // len(entries)))
            for required in ('JellyfinMinerGUI.exe', 'runtime/node/node.exe', 'runtime/ffmpeg/ffmpeg.exe', 'runtime/ffmpeg/ffprobe.exe'):
                if not (stage / required).is_file():
                    raise ValueError('El paquete está incompleto.')
            (stage / '.complete').write_text(spec['sha256'])
        events.put(('done', None))
    except Exception as exc:
        try:
            ROOT.mkdir(parents=True, exist_ok=True)
            (ROOT / 'install-error.log').write_text(traceback.format_exc(), encoding='utf-8')
        except OSError:
            pass
        events.put(('error', f'{exc}\nRegistro: {ROOT / "install-error.log"}'))


class BackendInstallDialog(QDialog):
    def __init__(self, parent, on_ready):
        super().__init__(parent)
        self.setWindowTitle('Instalar Jelly2Anki Backend')
        self.setMinimumWidth(380)
        self.on_ready = on_ready
        self.events = queue.Queue()
        self.cancelled = threading.Event()
        self.worker = None
        layout = QVBoxLayout(self)
        self.label = QLabel('Preparando descarga del backend...')
        self.progress = QProgressBar()
        self.button = QPushButton('Cancelar')
        for widget in (self.label, self.progress, self.button):
            layout.addWidget(widget)
        self.button.clicked.connect(self.handle_button)
        self.timer = QTimer(self)
        self.timer.timeout.connect(self.poll)
        self.start()

    def start(self):
        self.cancelled.clear()
        self.button.setText('Cancelar')
        self.worker = threading.Thread(target=install_backend, args=(self.events, self.cancelled), daemon=True)
        self.worker.start()
        self.timer.start(100)

    def handle_button(self):
        if self.worker and self.worker.is_alive():
            self.cancelled.set()
            self.label.setText('Cancelando...')
        elif self.button.text() == 'Reintentar':
            self.start()
        else:
            self.reject()

    def reject(self):
        if self.worker and self.worker.is_alive():
            self.cancelled.set()
            return
        super().reject()

    def poll(self):
        while True:
            try:
                kind, value = self.events.get_nowait()
            except queue.Empty:
                return
            if kind in ('download', 'extract'):
                self.label.setText('Descargando backend...' if kind == 'download' else 'Extrayendo componentes...')
                self.progress.setValue(value)
            elif kind == 'status':
                self.label.setText(value)
            elif kind == 'error':
                self.timer.stop()
                self.label.setText(value)
                self.button.setText('Reintentar')
                return
            elif kind == 'done':
                self.timer.stop()
                self.accept()
                self.on_ready()
                return
