"""Terminal commands, run from backend/.

    python -m app.cli set-password    Set or change the app login password (ends every session).
"""

import argparse
import getpass
import sys

from sqlalchemy.orm import Session

from app.auth import set_login_password
from app.db import make_engine
from app.settings import get_settings

MIN_PASSWORD_LENGTH = 12


def set_password() -> int:
    password = getpass.getpass("New app login password: ")
    if len(password) < MIN_PASSWORD_LENGTH:
        print(f"Use at least {MIN_PASSWORD_LENGTH} characters. Nothing was changed.")
        return 1
    if getpass.getpass("Repeat it: ") != password:
        print("The two entries differ. Nothing was changed.")
        return 1
    engine = make_engine(get_settings().database_url)
    try:
        with Session(engine) as db:
            ended = set_login_password(db, password)
            db.commit()
    finally:
        engine.dispose()
    print(f"Login password set. Sessions ended: {ended}.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("set-password", help="set or change the app login password (ends every session)")
    args = parser.parse_args(argv)
    if args.command == "set-password":
        return set_password()
    return 2


if __name__ == "__main__":
    sys.exit(main())
