#!/usr/bin/env python3
"""
Chromashift deploy script.

Ships a built dist/ to the test server over SFTP without ever leaving the site
half-uploaded, and keeps earlier releases so one command can put them back.

Usage:
    npm run build
    pip install -r requirements-deploy.txt
    python deploy.py                         # staging (default)
    python deploy.py --target production     # the live path
    python deploy.py --dist release/dist     # ship an already-built artifact
    python deploy.py --list                  # live release and kept releases
    python deploy.py --rollback              # point live at the release before it
    python deploy.py --rollback <release>    # ...or a named one (see --list)
    python deploy.py --dry-run               # print what would happen, change nothing

How a deploy works (docs/RELEASE.md):
    1. Upload dist/ to <releases>/<target>/<release>.partial, outside the web root,
       so nothing half-uploaded is ever served. Rename it to <release> when complete.
    2. Swap: the live path is a symlink to a release. A new link is made beside it
       and renamed over it with posix-rename, so each request is served entirely
       by the old release or the new one. (The first deploy onto a plain
       directory moves it into the store as a release first: a gap of one rename.)
    3. Prune: keep the live release and the newest --keep (default 3) others.
    A release is named <UTC time>-<first 12 chars of version.json sha>.

Targets (DEPLOY_REMOTE_DIR overrides either one; DEPLOY_RELEASES_DIR the store):
    staging     test.1ink.us/chromashift-staging   https://test.1ink.us/chromashift-staging/
    production  test.1ink.us/chromashift           https://test.1ink.us/chromashift/
    releases    chromashift-releases/<target>/     (home directory, not served)

Authentication comes only from the environment (or CI secrets); no credential,
placeholder or otherwise, is stored in this file. DEPLOY_USER is required, then
any of, in order of preference:
    1. SSH private key — DEPLOY_KEY env var (path to key file)
    2. SSH agent — SSH_AUTH_SOCK (e.g. ssh-add loaded keys)
"""

from __future__ import annotations

import argparse
import json
import os
import posixpath
import re
import sys
from datetime import datetime, timezone
from stat import S_ISDIR, S_ISLNK

try:
    import paramiko
except ImportError:
    print(
        "Error: paramiko is required. Install with: pip install -r requirements-deploy.txt",
        file=sys.stderr,
    )
    sys.exit(1)

# =============================================================================
# CONFIG
# =============================================================================

LOCAL_DIR = "dist"


def env_or_default(name: str, default: str) -> str:
    value = os.environ.get(name)
    if value is None or value.strip() == "":
        return default
    return value


HOST = env_or_default("DEPLOY_HOST", "1ink.us")
PORT = int(env_or_default("DEPLOY_PORT", "22"))

# Remote directories by target. Staging is the default so a bare `python deploy.py`
# can never replace the live site.
TARGETS = {
    "staging": "test.1ink.us/chromashift-staging",
    "production": "test.1ink.us/chromashift",
}
DEFAULT_TARGET = "staging"

# Releases live outside the web root so kept and half-uploaded ones are never served.
RELEASES_ROOT = env_or_default("DEPLOY_RELEASES_DIR", "chromashift-releases").strip("/")
DEFAULT_KEEP = 3
PARTIAL_SUFFIX = ".partial"

_KEY_CLASSES = (
    paramiko.Ed25519Key,
    paramiko.RSAKey,
    paramiko.ECDSAKey,
)


class DeployError(Exception):
    pass


def load_private_key(path: str) -> paramiko.PKey:
    """Load an SSH private key from disk without logging key material."""
    last_error: Exception | None = None
    for key_class in _KEY_CLASSES:
        try:
            return key_class.from_private_key_file(path)
        except paramiko.SSHException as exc:
            last_error = exc
    message = f"Could not load SSH private key at {path}"
    if last_error is not None:
        raise DeployError(message) from last_error
    raise DeployError(message)


def agent_keys() -> list[paramiko.PKey]:
    """Return keys offered by ssh-agent when SSH_AUTH_SOCK is available."""
    sock = os.environ.get("SSH_AUTH_SOCK")
    if not sock or not os.path.exists(sock):
        return []
    try:
        return list(paramiko.Agent().get_keys())
    except Exception:
        return []


def resolve_credentials() -> tuple[str, list[paramiko.PKey], str | None]:
    """
    Resolve deploy credentials from environment.

    Returns (username, private_keys, optional_password).
    Refuses placeholder values; password is optional when keys are available.
    """
    username = (os.environ.get("DEPLOY_USER") or "").strip()
    password = os.environ.get("DEPLOY_TOKEN") or os.environ.get("DEPLOY_PASS")
    key_path = os.path.expanduser(os.environ.get("DEPLOY_KEY") or "") or None

    if username in ("", "CHANGEME"):
        raise DeployError(
            "DEPLOY_USER is not set. Export the SFTP username "
            "(in CI: the DEPLOY_USER repository secret) before deploying."
        )

    keys: list[paramiko.PKey] = []
    if key_path:
        if not os.path.isfile(key_path):
            raise DeployError(f"DEPLOY_KEY path does not exist: {key_path}")
        keys.append(load_private_key(key_path))

    keys.extend(agent_keys())

    password_ok = password not in (None, "", "CHANGEME")
    if keys:
        return username, keys, password if password_ok else None

    if not password_ok:
        raise DeployError(
            "No deploy credentials configured. Set DEPLOY_KEY (or use ssh-agent via "
            "SSH_AUTH_SOCK), or set DEPLOY_PASS as a fallback."
        )

    return username, [], password


def connect_transport(
    username: str,
    keys: list[paramiko.PKey],
    password: str | None,
) -> paramiko.Transport:
    """Open an authenticated Paramiko transport. Never logs secrets."""
    transport = paramiko.Transport((HOST, PORT))
    auth_errors: list[str] = []

    for key in keys:
        try:
            transport.connect(username=username, pkey=key)
            return transport
        except paramiko.AuthenticationException:
            auth_errors.append("key")
            transport.close()
            transport = paramiko.Transport((HOST, PORT))

    if password is not None:
        try:
            transport.connect(username=username, password=password)
            return transport
        except paramiko.AuthenticationException as exc:
            auth_errors.append("password")
            transport.close()
            raise DeployError(
                f"Authentication failed for {username}@{HOST} "
                f"(tried: {', '.join(auth_errors) or 'no methods'})"
            ) from exc

    transport.close()
    raise DeployError(
        f"Authentication failed for {username}@{HOST} "
        f"(tried: {', '.join(auth_errors) or 'no methods'})"
    )


def is_dir(sftp: paramiko.SFTPClient, path: str) -> bool:
    try:
        return S_ISDIR(sftp.stat(path).st_mode)
    except OSError:
        return False


def mkdir_p(sftp: paramiko.SFTPClient, remote_path: str, *, dry_run: bool) -> None:
    """Ensure remote directory exists (mkdir -p behaviour)."""
    parts: list[str] = []
    path = remote_path.rstrip("/")
    while path and path != "/":
        if is_dir(sftp, path):
            break
        parts.append(path)
        path = os.path.dirname(path)

    for directory in reversed(parts):
        if dry_run:
            print(f"  + would create remote dir: {directory}")
            continue
        try:
            sftp.mkdir(directory)
            print(f"  + created remote dir: {directory}")
        except OSError:
            pass


def iter_local_files(local_dir: str) -> list[tuple[str, str, int]]:
    """Return (local_path, remote_relative_path, size_bytes) for every file."""
    files: list[tuple[str, str, int]] = []
    for root, _, filenames in os.walk(local_dir):
        rel_root = os.path.relpath(root, local_dir)
        if rel_root == ".":
            rel_root = ""
        for name in filenames:
            local_file = os.path.join(root, name)
            rel_file = os.path.join(rel_root, name).replace(os.sep, "/")
            files.append((local_file, rel_file, os.path.getsize(local_file)))
    files.sort(key=lambda item: item[1])
    return files


def format_bytes(num: float) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if num < 1024 or unit == "GB":
            return f"{num:.1f} {unit}" if unit != "B" else f"{int(num)} B"
        num /= 1024
    return f"{num:.1f} GB"


# =============================================================================
# RELEASES
# =============================================================================


def release_name(version: dict | None, now: datetime | None = None) -> str:
    """<UTC time>-<sha12>: sorts by deploy time, and says which commit it is."""
    stamp = (now or datetime.now(timezone.utc)).strftime("%Y%m%dT%H%M%SZ")
    sha = str((version or {}).get("sha") or "unknown")
    sha = re.sub(r"[^0-9A-Za-z]", "", sha)[:12] or "unknown"
    return f"{stamp}-{sha}"


def read_remote_version(sftp: paramiko.SFTPClient, directory: str) -> dict | None:
    try:
        with sftp.open(f"{directory}/version.json", "r") as handle:
            return json.loads(handle.read().decode("utf-8"))
    except (OSError, ValueError):
        return None


def list_releases(sftp: paramiko.SFTPClient, store: str) -> list[str]:
    """Complete releases in the store (the live one included), oldest first."""
    try:
        entries = sftp.listdir_attr(store)
    except OSError:
        return []
    return sorted(
        e.filename
        for e in entries
        if S_ISDIR(e.st_mode) and not e.filename.endswith(PARTIAL_SUFFIX)
    )


def live_release(sftp: paramiko.SFTPClient, live: str) -> str | None:
    """The release the live symlink points at, or None (absent, or a plain directory)."""
    try:
        if not S_ISLNK(sftp.lstat(live).st_mode):
            return None
        return posixpath.basename(sftp.readlink(live).rstrip("/"))
    except OSError:
        return None


def remove_tree(sftp: paramiko.SFTPClient, path: str) -> None:
    for entry in sftp.listdir_attr(path):
        full = f"{path}/{entry.filename}"
        if S_ISDIR(entry.st_mode):
            remove_tree(sftp, full)
        else:
            sftp.remove(full)
    sftp.rmdir(path)


def upload_tree(
    sftp: paramiko.SFTPClient,
    files: list[tuple[str, str, int]],
    remote_dir: str,
) -> None:
    """Upload files into a fresh remote_dir. index.html goes last."""
    files = sorted(files, key=lambda f: (f[1] == "index.html", f[1]))
    made: set[str] = set()
    for local_file, rel, _ in files:
        parent = posixpath.dirname(f"{remote_dir}/{rel}")
        if parent not in made:
            mkdir_p(sftp, parent, dry_run=False)
            made.add(parent)
        sftp.put(local_file, f"{remote_dir}/{rel}")
    print(f"  uploaded {len(files)} files")


def adopt_plain_live(sftp: paramiko.SFTPClient, live: str, store: str) -> str | None:
    """
    One-time migration: a live path that is still a plain directory (every deploy
    before #272) moves into the store as a release of its own. Until the symlink
    lands the path is missing for the gap between two renames; every later swap
    is atomic. Returns the name it was given.
    """
    try:
        attrs = sftp.lstat(live)
    except OSError:
        return None
    if S_ISLNK(attrs.st_mode) or not S_ISDIR(attrs.st_mode):
        return None
    # Named by when it was deployed (its mtime), so it sorts before what replaces it.
    deployed = datetime.fromtimestamp(attrs.st_mtime or 0, timezone.utc)
    name = release_name(read_remote_version(sftp, live), deployed)
    while is_dir(sftp, f"{store}/{name}"):
        name += "-1"
    mkdir_p(sftp, store, dry_run=False)
    sftp.rename(live, f"{store}/{name}")
    print(f"  adopted the plain live directory as release {name}")
    return name


def point_live_at(sftp: paramiko.SFTPClient, live: str, store: str, release: str) -> None:
    """Atomically make the live path a symlink to <store>/<release>.

    The link is relative, created beside the live path and renamed over it with
    posix-rename (one rename(2) on the server), so every request sees either the
    old release or the new one."""
    target = posixpath.relpath(f"{store}/{release}", posixpath.dirname(live) or ".")
    tmp = f"{live}.next"
    try:
        sftp.remove(tmp)
    except OSError:
        pass
    mkdir_p(sftp, posixpath.dirname(live), dry_run=False)
    sftp.symlink(target, tmp)
    sftp.posix_rename(tmp, live)


def prune(
    sftp: paramiko.SFTPClient, store: str, live: str, keep: int, *, dry_run: bool
) -> None:
    """Keep the live release and the newest `keep` others; drop dead .partial uploads."""
    current = live_release(sftp, live)
    others = [r for r in list_releases(sftp, store) if r != current]
    for name in others[: max(0, len(others) - keep)]:
        print(f"  {'would prune' if dry_run else 'pruned'} {store}/{name}")
        if not dry_run:
            remove_tree(sftp, f"{store}/{name}")
    if dry_run:
        return
    try:
        entries = sftp.listdir_attr(store)
    except OSError:
        return
    for entry in entries:
        if entry.filename.endswith(PARTIAL_SUFFIX):
            remove_tree(sftp, f"{store}/{entry.filename}")


def describe(version: dict | None) -> str:
    if not version:
        return "no version.json"
    return f"sha {version.get('sha')} dirty={version.get('dirty')} built {version.get('builtAt')}"


# =============================================================================
# COMMANDS
# =============================================================================


def cmd_list(sftp: paramiko.SFTPClient, live: str, store: str) -> None:
    current = live_release(sftp, live)
    if current is None:
        print(f"live  {live} (not a release symlink): {describe(read_remote_version(sftp, live))}")
    for name in reversed(list_releases(sftp, store)):
        mark = "live " if name == current else "kept "
        print(f"{mark} {name}: {describe(read_remote_version(sftp, f'{store}/{name}'))}")


def cmd_deploy(
    sftp: paramiko.SFTPClient,
    local: str,
    live: str,
    store: str,
    keep: int,
    *,
    dry_run: bool,
) -> None:
    files = iter_local_files(local)
    with open(os.path.join(local, "version.json"), encoding="utf-8") as handle:
        version = json.load(handle)
    release = release_name(version)
    print(f"release {release}: {describe(version)}")
    print(f"upload  {len(files)} files ({format_bytes(sum(f[2] for f in files))}) to {store}/{release}")
    print(f"replace {live} ({live_release(sftp, live) or 'not a release symlink'}): "
          f"{describe(read_remote_version(sftp, live))}")
    if dry_run:
        prune(sftp, store, live, keep, dry_run=True)
        print("Dry run complete — no remote changes were made.")
        return

    mkdir_p(sftp, store, dry_run=False)
    partial = f"{store}/{release}{PARTIAL_SUFFIX}"
    if is_dir(sftp, partial):
        remove_tree(sftp, partial)
    upload_tree(sftp, files, partial)
    sftp.rename(partial, f"{store}/{release}")
    adopt_plain_live(sftp, live, store)
    point_live_at(sftp, live, store, release)
    print(f"live    {release}")
    prune(sftp, store, live, keep, dry_run=False)
    print("Done.")


def cmd_rollback(
    sftp: paramiko.SFTPClient,
    live: str,
    store: str,
    wanted: str | None,
    *,
    dry_run: bool,
) -> None:
    current = live_release(sftp, live)
    releases = list_releases(sftp, store)
    if wanted is None:
        older = [r for r in releases if current is None or r < current]
        if not older:
            raise DeployError(f"No release older than {current} in {store}; nothing to roll back to.")
        wanted = older[-1]
    elif wanted not in releases:
        raise DeployError(f"No release {wanted!r} in {store}. Kept: {', '.join(releases) or 'none'}")
    print(f"replace {live} ({current or 'not a release symlink'}): {describe(read_remote_version(sftp, live))}")
    print(f"with    {wanted}: {describe(read_remote_version(sftp, f'{store}/{wanted}'))}")
    if dry_run:
        print("Dry run complete — no remote changes were made.")
        return
    adopt_plain_live(sftp, live, store)
    point_live_at(sftp, live, store, wanted)
    print(f"live    {wanted}")
    print("Done.")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Deploy Chromashift dist/ via SFTP.")
    parser.add_argument(
        "--target",
        choices=sorted(TARGETS),
        default=DEFAULT_TARGET,
        help=f"Which site (default: {DEFAULT_TARGET}). DEPLOY_REMOTE_DIR overrides the directory.",
    )
    parser.add_argument("--dist", default=LOCAL_DIR, help="Build to ship (default: dist).")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--list", action="store_true", help="Show the live and kept releases.")
    action.add_argument(
        "--rollback",
        nargs="?",
        const="",
        metavar="RELEASE",
        help="Point live at a kept release (default: the newest one older than live).",
    )
    parser.add_argument(
        "--keep",
        type=int,
        default=DEFAULT_KEEP,
        help=f"Kept releases besides the live one (default: {DEFAULT_KEEP}).",
    )
    parser.add_argument("--dry-run", action="store_true", help="Change nothing on the server.")
    args = parser.parse_args(argv)
    if args.keep < 1:
        parser.error("--keep must be at least 1, so there is always something to roll back to")
    return args


def resolve_remote_dir(target: str) -> str:
    return env_or_default("DEPLOY_REMOTE_DIR", TARGETS[target]).strip("/")


def main() -> None:
    args = parse_args()
    live = resolve_remote_dir(args.target)
    store = f"{RELEASES_ROOT}/{args.target}"
    local = os.path.abspath(args.dist)

    deploying = not args.list and args.rollback is None
    if deploying:
        if not os.path.isfile(os.path.join(local, "index.html")):
            print(f"Error: {args.dist}/index.html not found. Run 'npm run build' first.", file=sys.stderr)
            sys.exit(1)
        if not os.path.isfile(os.path.join(local, "version.json")):
            print(f"Error: {args.dist}/version.json not found; not a release build.", file=sys.stderr)
            sys.exit(1)

    try:
        username, keys, password = resolve_credentials()
    except DeployError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)

    mode = "DRY RUN" if args.dry_run else ("LIST" if args.list else "ROLLBACK" if args.rollback is not None else "DEPLOY")
    print(f"{mode}: {username}@{HOST}:{PORT} target {args.target} ({live})")
    sys.stdout.flush()

    try:
        transport = connect_transport(username, keys, password)
    except (DeployError, OSError) as exc:
        print(f"Connection failed: {exc}", file=sys.stderr)
        sys.exit(1)
    sftp = paramiko.SFTPClient.from_transport(transport)
    try:
        if args.list:
            cmd_list(sftp, live, store)
        elif args.rollback is not None:
            cmd_rollback(sftp, live, store, args.rollback or None, dry_run=args.dry_run)
        else:
            cmd_deploy(sftp, local, live, store, args.keep, dry_run=args.dry_run)
    except DeployError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
    finally:
        sftp.close()
        transport.close()


if __name__ == "__main__":
    main()
