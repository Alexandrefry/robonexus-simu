#!/usr/bin/env python3
"""
Serveur HTTP/1.1 local haute fiabilité pour le Simulateur Tactique RoboNexus — DaVinciBot.
Zéro dépendance externe (bibliothèque standard Python 3 uniquement).
Inclut :
  - Keep-Alive HTTP/1.1 + compression Gzip à la volée (évite tout ERR_CONNECTION_RESET sous Windows)
  - Auto-découverte des fichiers .glb dans assets/ et assets/robots/
  - Upload direct d'un nouveau robot .glb par glisser-déposer (POST /api/upload-glb)
  - Sauvegarde des profils et électro-aimants dans config/robots.json (POST /api/save-robots)
"""

import argparse
import gzip
import json
import mimetypes
import os
import re
import socket
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT_DIR = Path(__file__).resolve().parent
ASSETS_DIR = ROOT_DIR / "assets"
ROBOTS_DIR = ASSETS_DIR / "robots"
CONFIG_FILE = ROOT_DIR / "config" / "robots.json"

ROBOTS_DIR.mkdir(parents=True, exist_ok=True)
CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)

MIME_MAP = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
}

GZIP_EXTENSIONS = {".html", ".css", ".js", ".mjs", ".json", ".svg", ".glb", ".gltf"}
GZIP_CACHE: dict[str, tuple[float, int, bytes]] = {}


def sanitize_filename(name: str) -> str:
    base = os.path.basename(name)
    base = re.sub(r"[^A-Za-z0-9._\-]", "_", base)
    if not base.lower().endswith(".glb"):
        base += ".glb"
    return base


def load_robots_config() -> dict:
    if CONFIG_FILE.exists():
        try:
            data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        except Exception:
            data = {"profiles": []}
    else:
        data = {"profiles": []}

    profiles = data.get("profiles", [])
    known_paths = {p.get("glbPath", "").replace("\\", "/").lower() for p in profiles}

    excluded = {"assets/assem1_simu.glb", "assets/flag2_simu.glb"}
    candidates = []
    if ASSETS_DIR.exists():
        for f in sorted(ASSETS_DIR.glob("*.glb")):
            rel = f"assets/{f.name}"
            if rel.lower() not in excluded:
                candidates.append((f, rel))
    if ROBOTS_DIR.exists():
        for f in sorted(ROBOTS_DIR.glob("*.glb")):
            rel = f"assets/robots/{f.name}"
            candidates.append((f, rel))

    changed = False
    for fpath, rel in candidates:
        if rel.lower() not in known_paths:
            stem = fpath.stem
            profiles.append({
                "id": f"auto_{re.sub(r'[^a-zA-Z0-9_]', '_', stem).lower()}",
                "name": f"CAO · {stem}",
                "glbPath": rel,
                "description": "Assemblage SolidWorks détecté automatiquement (électro-aimants auto-scannés).",
                "autoDetectMagnets": True,
                "scale": "auto",
                "yawOffsetDeg": 0,
                "groundOffset": "auto",
                "replaceOmniWheels": True,
                "maxSpeed": 1.85,
                "acceleration": 6.5,
                "maxOmega": 4.2,
                "angularAccel": 14.0,
                "mass": 6.5,
                "magnets": []
            })
            known_paths.add(rel.lower())
            changed = True

    data["profiles"] = profiles
    if changed:
        CONFIG_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return data


class SimulatorRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        first = str(args[0]) if args else ""
        if "/api/" in first:
            sys.stderr.write("%s - - [%s] %s\n" % (
                self.address_string(),
                self.log_date_time_string(),
                fmt % args
            ))

    def _send_bytes(self, payload: bytes, content_type: str, status: int = 200, extra_headers: dict | None = None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Access-Control-Allow-Origin", "*")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        if payload:
            mv = memoryview(payload)
            step = 65536
            for off in range(0, len(mv), step):
                self.wfile.write(mv[off:off + step])
                self.wfile.flush()

    def _send_json(self, payload: dict, status: int = 200):
        raw = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
        self._send_bytes(raw, "application/json; charset=utf-8", status=status)

    def do_OPTIONS(self):
        self._send_bytes(b"", "text/plain", status=204, extra_headers={
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, X-Filename",
        })

    def do_GET(self):
        parsed = urlparse(self.path)
        req_path = unquote(parsed.path)

        if req_path == "/api/robots":
            cfg = load_robots_config()
            self._send_json({"ok": True, "config": cfg})
            return

        if req_path == "/api/health":
            self._send_json({"ok": True, "service": "RoboNexus-Simu-DVB"})
            return

        if req_path == "/favicon.ico":
            self._send_bytes(b"", "image/x-icon", status=204)
            return

        if req_path == "/" or req_path == "":
            req_path = "/index.html"

        # Résolution sécurisée dans ROOT_DIR
        rel = req_path.lstrip("/\\")
        target = (ROOT_DIR / rel).resolve()
        if not str(target).startswith(str(ROOT_DIR)) or not target.is_file():
            self._send_json({"ok": False, "error": f"Not found: {req_path}"}, status=404)
            return

        ext = target.suffix.lower()
        ctype = MIME_MAP.get(ext) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        data = target.read_bytes()

        accept_enc = self.headers.get("Accept-Encoding", "")
        extra = {}
        if ext in GZIP_EXTENSIONS and "gzip" in accept_enc and len(data) > 1024:
            st = target.stat()
            ck = str(target)
            cached = GZIP_CACHE.get(ck)
            if cached and cached[0] == st.st_mtime and cached[1] == st.st_size:
                data = cached[2]
            else:
                gz = gzip.compress(data, compresslevel=9)
                GZIP_CACHE[ck] = (st.st_mtime, st.st_size, gz)
                data = gz
            extra["Content-Encoding"] = "gzip"

        self._send_bytes(data, ctype, status=200, extra_headers=extra)

    def do_POST(self):
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length) if length > 0 else b""

        if parsed.path == "/api/save-robots":
            try:
                payload = json.loads(body.decode("utf-8"))
                CONFIG_FILE.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
                self._send_json({"ok": True})
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=400)
            return

        if parsed.path == "/api/save-trajectories":
            try:
                payload = json.loads(body.decode("utf-8"))
                traj_file = ROOT_DIR / "config" / "trajectories.json"
                traj_file.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
                self._send_json({"ok": True})
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=400)
            return

        if parsed.path == "/api/upload-glb":
            try:
                raw_name = self.headers.get("X-Filename", "robot_custom.glb")
                fname = sanitize_filename(raw_name)
                dest = ROBOTS_DIR / fname
                dest.write_bytes(body)
                rel_path = f"assets/robots/{fname}"
                cfg = load_robots_config()
                self._send_json({"ok": True, "glbPath": rel_path, "filename": fname, "config": cfg})
            except Exception as exc:
                self._send_json({"ok": False, "error": str(exc)}, status=500)
            return

        self._send_json({"ok": False, "error": "Unknown endpoint"}, status=404)


def find_free_port(preferred: int = 8765) -> int:
    for port in range(preferred, preferred + 25):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return preferred


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    parser = argparse.ArgumentParser(description="Serveur Simulateur RoboNexus DaVinciBot")
    parser.add_argument("--port", type=int, default=8765, help="Port HTTP local (défaut: 8765)")
    parser.add_argument("--no-browser", action="store_true", help="Ne pas ouvrir automatiquement le navigateur")
    args = parser.parse_args()

    os.chdir(ROOT_DIR)
    load_robots_config()
    port = find_free_port(args.port)
    server = ReusableThreadingHTTPServer(("127.0.0.1", port), SimulatorRequestHandler)
    url = f"http://127.0.0.1:{port}"

    print("=" * 68, flush=True)
    print("  DAVINCIBOT — SIMULATEUR TACTIQUE ROBONEXUS (CAPTURE THE FLAG)", flush=True)
    print(f"  Serveur actif sur : {url}", flush=True)
    print("  Pour changer de robot : glissez-déposez un .glb dans l'interface", flush=True)
    print("  ou copiez-le dans le dossier assets/robots/.", flush=True)
    print("  Fermez cette fenêtre ou appuyez sur Ctrl+C pour arrêter.", flush=True)
    print("=" * 68, flush=True)

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt du serveur.")
        server.server_close()
        sys.exit(0)


if __name__ == "__main__":
    main()
