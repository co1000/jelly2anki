import sys
import unittest
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
sys.path.insert(0, str(BACKEND))

import ai_service
import gui_launcher
import image_service
import scraper_service
import translator_service


class BackendSmokeTests(unittest.TestCase):
    def test_python_services_import_without_anki_or_spacy(self):
        self.assertTrue(callable(ai_service.run_server))
        self.assertTrue(callable(image_service.run_server))
        self.assertTrue(callable(scraper_service.run_server))
        self.assertTrue(callable(translator_service.run_server))

    def test_image_search_query_falls_back_without_spacy(self):
        self.assertEqual(
            image_service.extract_search_terms("a quiet red fox near a stream"),
            "quiet red fox stream"
        )

    def test_backend_reads_the_bundled_extension_version(self):
        self.assertEqual(gui_launcher.read_extension_version(str(ROOT)), "2.2.1")


if __name__ == "__main__":
    unittest.main()
