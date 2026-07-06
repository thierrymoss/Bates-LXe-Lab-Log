from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse
from pathlib import Path
import json
import mimetypes
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent
ENTRY_DIR = ROOT / "Log Entries"
ENTRY_DIR.mkdir(exist_ok=True)


class LabLogHandler(BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        # Respond to CORS preflight with appropriate headers and no body
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/entries":
            entries = []
            files = list(ENTRY_DIR.glob("*.json"))
            for path in files:
                try:
                    with path.open("r", encoding="utf-8") as fh:
                        entry = json.load(fh)
                    # attach file mtime as fallback date if missing
                    entry['_file_mtime'] = path.stat().st_mtime
                    entries.append(entry)
                except Exception:
                    continue

            # Prefer sorting by the saved `date` field (ISO string); fall back to file mtime
            def entry_date_key(e):
                d = e.get('date')
                if isinstance(d, str):
                    try:
                        # handle trailing Z
                        if d.endswith('Z'):
                            d = d.replace('Z', '+00:00')
                        return datetime.fromisoformat(d)
                    except Exception:
                        pass
                # fallback to file modification time
                return datetime.fromtimestamp(e.get('_file_mtime', 0), timezone.utc)

            entries.sort(key=entry_date_key, reverse=True)
            # remove internal helper field before sending
            for e in entries:
                e.pop('_file_mtime', None)

            self._send_json(200, entries)
            return

        if parsed.path in {"/", "/lab_log.html"}:
            self._serve_file("lab_log.html")
            return

        self._serve_file(parsed.path.lstrip("/"))

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/entries":
            self._send_json(404, {"error": "not found"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length).decode("utf-8")
        entry = json.loads(body)

        # Canonicalize/save metadata on the server so the client can reconcile
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")

        # Always assign server-generated id and date for canonicalization
        canonical_id = stamp
        entry["id"] = canonical_id

        # Ensure there's an ISO date string for deterministic sorting
        entry["date"] = stamp

        file_name = f"{stamp}-{canonical_id}.json"
        target = ENTRY_DIR / file_name
        target.write_text(json.dumps(entry, indent=2, ensure_ascii=False), encoding="utf-8")

        # Return the canonical saved entry so the client can update its session copy
        self._send_json(200, {"ok": True, "file": file_name, "entry": entry})

    def _serve_file(self, relative_path):
        if not relative_path:
            relative_path = "lab_log.html"

        path = ROOT / relative_path
        if not path.exists() or path.is_dir():
            self._send_json(404, {"error": "not found"})
            return

        mime_type, _ = mimetypes.guess_type(str(path))
        if mime_type is None:
            mime_type = "application/octet-stream"

        self.send_response(200)
        self.send_header("Content-Type", mime_type)
        # Allow requests from file:// or other origins
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(path.read_bytes())

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    host = "0.0.0.0"
    port = 8000
    server = ThreadingHTTPServer((host, port), LabLogHandler)
    print(f"Lab log server running at http://{host}:{port} (accessible on LAN)")
    server.serve_forever()
