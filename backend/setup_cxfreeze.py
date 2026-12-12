import os
import sys

from cx_Freeze import Executable, setup


python_tcl_dir = os.path.join(sys.base_prefix, "tcl")


build_options = {
    "packages": [
        "flask",
        "waitress",
        "deep_translator",
        "curl_cffi",
        "bs4",
        "requests",
        "translator_service",
        "scraper_service",
        "ai_service",
        "image_service",
    ],
    "include_files": [
        (os.path.join(python_tcl_dir, "tcl8.6"), "tcl/tcl8.6"),
        (os.path.join(python_tcl_dir, "tk8.6"), "tcl/tk8.6"),
        ("server.js", "server.js"),
        ("services", "services"),
        ("database", "database"),
        ("node_modules", "node_modules"),
        ("../extension/manifest.json", "extension/manifest.json"),
        ("icono_app.ico", "icono_app.ico"),
    ],
    "include_msvcr": True,
}

setup(
    name="Jelly2AnkiBackend",
    version="2.2.1",
    options={"build_exe": build_options},
    executables=[
        Executable(
            "gui_launcher.py",
            base="gui",
            target_name="JellyfinMinerGUI.exe",
            icon="icono_app.ico",
        )
    ],
)
