"""Stub API for the phone harness: preparation is ready, generate hangs."""
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PREP = {
    "success": True,
    "data": {
        "id": "prep-1",
        "projectId": "project-1",
        "userId": "user-1",
        "status": "completed",
        "context": {
            "title": "حملة إعلانية",
            "idea": "متجر إلكتروني",
            "language": "ar",
            "direction": "rtl",
            "generatedAt": "2026-01-01T00:00:00.000Z",
        },
        "contentPackageReady": True,
        "progress": {"percent": 100, "completed": 4, "total": 4},
        "resources": [],
        "updatedAt": "2026-01-02T00:00:00.000Z",
    },
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        sys.stderr.write("STUB %s %s\n" % (self.command, self.path))

    def _send(self, payload, status=200):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if "/projects/project-1/preparation" in self.path:
            return self._send(PREP)
        return self._send({"success": True, "data": None})

    def do_POST(self):
        if "/video/generate-animation" in self.path:
            # Hold the request open: the panel's pending state is what we shoot.
            length = int(self.headers.get("Content-Length") or 0)
            if length:
                self.rfile.read(length)
            time.sleep(120)
            return self._send({"success": False}, 504)
        return self._send({"success": True, "data": None})

    def do_PATCH(self):
        return self._send({"success": True, "data": None})


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 5001), Handler).serve_forever()
