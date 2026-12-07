#!/usr/bin/env python3
import argparse
import functools
import http.server
import os
import sys
import threading
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
PAGE = "/index.html"


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


def abrir_navegador(url):
    try:
        webbrowser.open(url)
    except Exception:
        pass


def main():
    parser = argparse.ArgumentParser(description="Servidor local para Jarret Corner")
    parser.add_argument("port", nargs="?", type=int, default=8000)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()

    handler = functools.partial(Handler, directory=ROOT)

    try:
        server = http.server.ThreadingHTTPServer((args.host, args.port), handler)
    except OSError as error:
        sys.exit(f"No pude abrir {args.host}:{args.port} -> {error}")

    url = f"http://{args.host}:{server.server_port}{PAGE}"
    print(f"Jarret Corner disponible en {url}")
    print("Ctrl+C para detener el servidor.")

    if not args.no_open:
        threading.Timer(0.6, abrir_navegador, args=(url,)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
