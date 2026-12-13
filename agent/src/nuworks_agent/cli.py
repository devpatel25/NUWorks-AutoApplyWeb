"""`agent` command line. FR-AGT-1: `pair`, `run`. FR-AGT-2: `login`."""

import argparse
import os
import sys

from nuworks_agent import api, session
from nuworks_agent.runner import run_session, summary
from nuworks_agent.scrape import TransientScrapeError

_PAIR_AGAIN = "Run `agent pair <code>` with a new code from the web app."


def _login() -> int:
    try:
        session.login()
    except TimeoutError:
        print("Timed out waiting for NUworks login; no session saved.", file=sys.stderr)
        return 1
    print("Logged in to NUworks; session saved.")
    return 0


def _pair(args: argparse.Namespace) -> int:
    if not args.api_url:
        print("Pass --api-url (or set NUWORKS_AGENT_API_URL).", file=sys.stderr)
        return 1
    try:
        api.pair(args.api_url, args.code, args.device_name)
    except (api.ApiError, ValueError) as e:
        print(f"Pairing failed: {e}", file=sys.stderr)
        return 1
    print("Paired. The device token is stored on this laptop only.")
    return 0


def _run(args: argparse.Namespace) -> int:
    device = api.load_device()
    if device is None:
        print(f"Not paired. {_PAIR_AGAIN}", file=sys.stderr)
        return 1
    try:
        result = run_session(api.ApiClient(device), once=args.once)
    except api.Unauthorized:
        print(f"This device was revoked or is unknown. {_PAIR_AGAIN}", file=sys.stderr)
        return 1
    except (api.ApiError, TransientScrapeError) as e:
        print(f"Run failed: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Stopped.")
        return 0
    print(summary(result))
    return 1 if result.status == "session_expired" else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="agent")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("login", help="log in to NUworks in a visible browser")
    p = sub.add_parser("pair", help="pair this laptop with your account")
    p.add_argument("code", help="8-character one-time code from the web app")
    p.add_argument("--api-url", default=os.environ.get("NUWORKS_AGENT_API_URL"))
    p.add_argument("--device-name", default="My laptop")
    r = sub.add_parser("run", help="check NUworks and upload new matches")
    r.add_argument("--once", action="store_true", help="one pass, then exit")
    args = parser.parse_args(argv)
    return {"login": lambda a: _login(), "pair": _pair, "run": _run}[args.command](args)
