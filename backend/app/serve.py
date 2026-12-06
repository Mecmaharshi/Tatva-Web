"""Production launcher, run at Windows login by the Startup shortcut (ADR 0002).

    pythonw -m app.serve

Binds to 127.0.0.1 only and logs to backend/logs/server.log. Under pythonw there is
no console, so anything written to stdout or stderr outside logging is discarded.
"""

import logging
import logging.config
import os
import sys

import uvicorn

from app.settings import get_settings

HOST = "127.0.0.1"


def log_config(log_file: str) -> dict:
    return {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": {"default": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"}},
        "handlers": {
            "file": {
                "class": "logging.handlers.RotatingFileHandler",
                "filename": log_file,
                "maxBytes": 1_000_000,
                "backupCount": 5,
                "encoding": "utf-8",
                "formatter": "default",
            }
        },
        "root": {"handlers": ["file"], "level": "INFO"},
    }


def main() -> None:
    if sys.stdout is None or sys.stderr is None:  # started by pythonw
        sys.stdout = sys.stderr = open(os.devnull, "w")
    settings = get_settings()
    settings.log_dir.mkdir(parents=True, exist_ok=True)
    logging.config.dictConfig(log_config(str(settings.log_dir / "server.log")))
    try:
        uvicorn.run(
            "app.main:app",  # imported only now, so its startup warnings reach the log file
            host=HOST,
            port=settings.port,
            log_config=None,  # keep the file logging configured above
            proxy_headers=False,  # no proxy in front; never trust X-Forwarded-* headers
            server_header=False,
        )
    except Exception:
        logging.getLogger(__name__).exception("Server stopped with an error.")
        raise


if __name__ == "__main__":
    main()
