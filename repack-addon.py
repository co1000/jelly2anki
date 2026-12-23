"""Replace the addon entry point in a built package without rebuilding runtimes."""
from pathlib import Path
import shutil
import zipfile

root = Path(__file__).resolve().parent
archive = root / 'artifacts/jelly2anki.ankiaddon'
temporary = archive.with_suffix('.tmp')
try:
    with zipfile.ZipFile(archive) as source, zipfile.ZipFile(temporary, 'w') as target:
        for entry in source.infolist():
            if entry.filename == '__init__.py':
                target.writestr(entry, (root / 'anki-addon/__init__.py').read_bytes())
            else:
                with source.open(entry) as src, target.open(entry, 'w') as dst:
                    shutil.copyfileobj(src, dst)
    temporary.replace(archive)
finally:
    temporary.unlink(missing_ok=True)
