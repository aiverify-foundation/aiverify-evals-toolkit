import argparse
import sys

import toml

# Load metadata from pyproject.toml
with open("pyproject.toml", "r") as f:
    pyproject = toml.load(f)

_project = pyproject["project"]
_author = _project["authors"][0]
app_name = _project["name"]
__version__ = _project["version"]
__author__ = (
    f"{_author['name']} <{_author['email']}>"
    if _author.get("email")
    else _author["name"]
)
__license__ = _project["license"]
__description__ = _project["description"]


def welcome() -> None:
    """
    Display Project Moonshot logo
    """
    logo = "  _____           _           _     __  __                       _           _   \n"
    logo += " |  __ \\         (_)         | |   |  \\/  |                     | |         | |  \n"
    logo += " | |__) | __ ___  _  ___  ___| |_  | \\  / | ___   ___  _ __  ___| |__   ___ | |_ \n"
    logo += " |  ___/ '__/ _ \\| |/ _ \\/ __| __| | |\\/| |/ _ \\ / _ \\| '_ \\/ __| '_ \\ / _ \\| __|\n"
    logo += " | |   | | | (_) | |  __/ (__| |_  | |  | | (_) | (_) | | | \\__ \\ | | | (_) | |_ \n"
    logo += " |_|   |_|  \\___/| |\\___|\\___|\\__| |_|  |_|\\___/ \\___/|_| |_|___/_| |_|\\___/ \\__|\n"
    logo += "                _/ |                                                             \n"
    logo += "               |__/                                                              \n"
    print(logo)


def _parse_args() -> tuple[argparse.Namespace, list[str]]:
    """
    Parse launcher-level arguments; everything else is left for the Click CLI.
    """
    parser = argparse.ArgumentParser(
        description="Moonshot launcher. Runs the CLI by default; use --api to run the backend server.",
        add_help=False,
    )
    parser.add_argument(
        "--api",
        action="store_true",
        help="Run the FastAPI backend server instead of the CLI.",
    )
    parser.add_argument(
        "--host", default="0.0.0.0", help="API host (only with --api). Default: 0.0.0.0"
    )
    parser.add_argument(
        "--port", type=int, default=8000, help="API port (only with --api). Default: 8000"
    )
    parser.add_argument(
        "--no-reload",
        action="store_true",
        help="Disable auto-reload (only with --api).",
    )
    args, remaining = parser.parse_known_args()
    if not args.api:
        # Without --api, leave -h/--help and all other arguments to the Click CLI.
        remaining = sys.argv[1:]
    elif "-h" in remaining or "--help" in remaining:
        parser.print_help()
        sys.exit(0)
    return args, remaining


def run_api(host: str, port: int, reload: bool) -> None:
    """
    Run the FastAPI backend server.
    """
    from domain.services.logger import configure_logger
    from domain.services.observability import initialize_observability

    configure_logger("moonshot.run_api")
    initialize_observability()

    from entrypoints.api import serve

    serve(host=host, port=port, reload=reload)


if __name__ == "__main__":
    args, remaining = _parse_args()

    if args.api:
        run_api(host=args.host, port=args.port, reload=not args.no_reload)
        sys.exit(0)

    # Hand the remaining arguments to the Click CLI
    sys.argv = [sys.argv[0], *remaining]

    # Display welcome message
    welcome()

    # Print metadata information
    print(f"Name: {app_name}")
    print(f"Version: {__version__}")
    print(f"Author: {__author__}")
    print(f"License: {__license__}")
    print(f"Description: {__description__}")
    print("\n")

    # Indicate that the application is running
    print("Running application...")

    from domain.services.app_config import AppConfig
    from domain.services.observability import initialize_observability
    from entrypoints.cli.cli import cli

    initialize_observability()

    # Load configuration
    config = AppConfig()

    # Run the CLI
    cli()
