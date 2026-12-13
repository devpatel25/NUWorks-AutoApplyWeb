"""`agent` command line. FR-AGT-2: `agent login`."""

import argparse
import sys

from nuworks_agent import session


def main() -> int:
    parser = argparse.ArgumentParser(prog="agent")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("login", help="log in to NUworks in a visible browser")
    parser.parse_args()

    try:
        session.login()
    except TimeoutError:
        print("Timed out waiting for NUworks login; no session saved.", file=sys.stderr)
        return 1
    print("Logged in to NUworks; session saved.")
    return 0
