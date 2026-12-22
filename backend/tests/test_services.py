import sys
import unittest
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
sys.path.insert(0, str(BACKEND))

import gui_launcher
import scraper_service
import translator_service


class BackendSmokeTests(unittest.TestCase):
    def test_python_services_import_without_anki_or_spacy(self):
        self.assertTrue(callable(scraper_service.run_server))
        self.assertTrue(callable(translator_service.run_server))

    def test_backend_reads_the_bundled_extension_version(self):
        self.assertEqual(gui_launcher.read_extension_version(str(ROOT)), "2.2.1")


if __name__ == "__main__":
    unittest.main()
