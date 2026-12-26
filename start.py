"""One-command launcher for Bahubali local server (HTTP default, or --https with local TLS cert)."""

from __future__ import annotations

import argparse
import sys

import uvicorn

from backend.tools_cert import ensure_dev_cert


def main() -> int:
    parser = argparse.ArgumentParser(description="Start Bahubali locally.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Port (default: 8000)")
    parser.add_argument("--https", action="store_true", help="Enable HTTPS using a generated local dev certificate")
    args = parser.parse_args()

    kwargs: dict = {"host": args.host, "port": args.port, "reload": False}
    if args.https:
        cert_path, key_path = ensure_dev_cert()
        kwargs["ssl_certfile"] = str(cert_path)
        kwargs["ssl_keyfile"] = str(key_path)
        print(f"Bahubali HTTPS running at https://{args.host}:{args.port} (local dev self-signed certificate)")
    else:
        print(f"Bahubali running at http://{args.host}:{args.port}")
    uvicorn.run("backend.app:app", **kwargs)
    return 0


if __name__ == "__main__":
    sys.exit(main())
