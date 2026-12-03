import os

import uvicorn

from . import config  # Load root .env before reading the service binding.


if __name__ == "__main__":
    host = os.getenv("FINANCE_HOST", "127.0.0.1")
    if host != "127.0.0.1":
        raise SystemExit("FINANCE_HOST must be 127.0.0.1")
    port = int(os.getenv("FINANCE_PORT", "8000"))
    if not 1 <= port <= 65535:
        raise SystemExit("Invalid FINANCE_PORT")
    uvicorn.run("app.main:app", host=host, port=port)
