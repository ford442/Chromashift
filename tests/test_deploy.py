"""deploy.py release logic against a fake SFTP backed by a temp directory.

    python -m unittest discover -s tests -p 'test_*.py'
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import deploy  # noqa: E402


class FakeSFTP:
    """The subset of paramiko.SFTPClient deploy.py uses, on the local disk.

    rename refuses an existing destination, like SFTPv3 servers do."""

    def __init__(self, root: str) -> None:
        self.root = root
        self.fail_rename_to: str | None = None

    def _p(self, path: str) -> str:
        return os.path.join(self.root, path)

    def stat(self, path):
        return os.stat(self._p(path))

    def lstat(self, path):
        return os.lstat(self._p(path))

    def symlink(self, source, dest):
        os.symlink(source, self._p(dest))

    def readlink(self, path):
        return os.readlink(self._p(path))

    def posix_rename(self, src, dst):
        os.replace(self._p(src), self._p(dst))

    def listdir_attr(self, path):
        out = []
        for name in os.listdir(self._p(path)):
            st = os.stat(os.path.join(self._p(path), name))
            entry = type("Attr", (), {"filename": name, "st_mode": st.st_mode})()
            out.append(entry)
        return out

    def mkdir(self, path):
        os.mkdir(self._p(path))

    def put(self, local, remote):
        shutil.copyfile(local, self._p(remote))

    def open(self, path, mode="r"):
        return open(self._p(path), mode + "b")

    def remove(self, path):
        os.remove(self._p(path))

    def rmdir(self, path):
        os.rmdir(self._p(path))

    def rename(self, src, dst):
        if self.fail_rename_to == dst:
            self.fail_rename_to = None  # fail once
            raise OSError("injected failure")
        if os.path.exists(self._p(dst)):
            raise OSError(f"{dst} exists")
        os.rename(self._p(src), self._p(dst))


def make_dist(root: Path, sha: str, body: str) -> Path:
    dist = root / f"dist-{sha}"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(body)
    (dist / "assets" / "app.js").write_text(f"// {sha}")
    (dist / "version.json").write_text(json.dumps({"sha": sha * 10, "dirty": False}))
    return dist


class DeployTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp())
        (self.tmp / "remote").mkdir()
        self.sftp = FakeSFTP(str(self.tmp / "remote"))
        self.live = "site/app"
        self.store = "releases/staging"

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp)

    def live_sha(self) -> str:
        return deploy.read_remote_version(self.sftp, self.live)["sha"]

    def deploy(self, sha: str, keep: int = 3) -> None:
        dist = self.tmp / f"dist-{sha}"
        if not dist.exists():
            make_dist(self.tmp, sha, sha)
        deploy.cmd_deploy(self.sftp, str(dist), self.live, self.store, keep, dry_run=False)

    def deploy_seq(self, *shas: str, keep: int = 3) -> None:
        # Release names sort by deploy time; give each deploy its own second.
        for i, sha in enumerate(shas):
            when = datetime(2026, 12, 5, 0, 0, i, tzinfo=timezone.utc)
            real = deploy.release_name
            deploy.release_name = lambda v, now=None, _w=when: real(v, now or _w)
            try:
                self.deploy(sha, keep)
            finally:
                deploy.release_name = real

    def test_first_deploy_creates_live_symlink(self) -> None:
        self.deploy_seq("aaaa")
        self.assertEqual(self.live_sha(), "aaaa" * 10)
        self.assertTrue(os.path.islink(self.tmp / "remote" / self.live))
        self.assertEqual(os.readlink(self.tmp / "remote" / self.live),
                         "../releases/staging/20261205T000000Z-aaaaaaaaaaaa")

    def test_deploy_keeps_previous_and_rollback_restores_it(self) -> None:
        self.deploy_seq("aaaa", "bbbb")
        self.assertEqual(self.live_sha(), "bbbb" * 10)
        self.assertEqual(len(deploy.list_releases(self.sftp, self.store)), 2)
        deploy.cmd_rollback(self.sftp, self.live, self.store, None, dry_run=False)
        self.assertEqual(self.live_sha(), "aaaa" * 10)
        # A second rollback has nothing older to go to; a named one goes forward.
        with self.assertRaises(deploy.DeployError):
            deploy.cmd_rollback(self.sftp, self.live, self.store, None, dry_run=False)
        newest = deploy.list_releases(self.sftp, self.store)[-1]
        deploy.cmd_rollback(self.sftp, self.live, self.store, newest, dry_run=False)
        self.assertEqual(self.live_sha(), "bbbb" * 10)

    def test_prune_keeps_live_and_n_others(self) -> None:
        self.deploy_seq("aaaa", "bbbb", "cccc", "dddd", keep=2)
        self.assertEqual(self.live_sha(), "dddd" * 10)
        kept = deploy.list_releases(self.sftp, self.store)
        self.assertEqual([k[-4:] for k in kept], ["bbbb", "cccc", "dddd"])

    def test_prune_never_removes_live_after_rollback(self) -> None:
        self.deploy_seq("aaaa", "bbbb", "cccc", keep=1)
        deploy.cmd_rollback(self.sftp, self.live, self.store, None, dry_run=False)
        deploy.prune(self.sftp, self.store, self.live, 1, dry_run=False)
        self.assertEqual(self.live_sha(), "bbbb" * 10)

    def test_plain_live_directory_is_adopted(self) -> None:
        old = self.tmp / "remote" / self.live
        old.mkdir(parents=True)
        (old / "index.html").write_text("old")
        os.utime(old, (1_700_000_000, 1_700_000_000))  # deployed long before
        self.deploy_seq("aaaa")
        kept = deploy.list_releases(self.sftp, self.store)
        self.assertEqual(len(kept), 2)
        self.assertTrue(any(k.endswith("-unknown") for k in kept))
        deploy.cmd_rollback(self.sftp, self.live, self.store, None, dry_run=False)
        self.assertEqual((self.tmp / "remote" / self.live / "index.html").read_text(), "old")

    def test_dry_run_changes_nothing(self) -> None:
        self.deploy_seq("aaaa")
        before = sorted(p for p in (self.tmp / "remote").rglob("*"))
        deploy.cmd_deploy(
            self.sftp, str(make_dist(self.tmp, "bbbb", "b")), self.live, self.store, 3, dry_run=True
        )
        self.assertEqual(sorted((self.tmp / "remote").rglob("*")), before)

    def test_failed_upload_leaves_live_alone(self) -> None:
        self.deploy_seq("aaaa")
        put = self.sftp.put
        def failing(local, remote):
            if remote.endswith("app.js"):
                raise OSError("connection lost")
            put(local, remote)
        self.sftp.put = failing  # type: ignore[method-assign]
        with self.assertRaises(OSError):
            self.deploy_seq("bbbb")
        self.assertEqual(self.live_sha(), "aaaa" * 10)
        self.sftp.put = put  # type: ignore[method-assign]
        self.deploy_seq("cccc")  # the dead .partial is cleaned up
        self.assertFalse(any(n.endswith(".partial") for n in os.listdir(self.tmp / "remote" / self.store)))

    def test_rollback_unknown_release(self) -> None:
        self.deploy_seq("aaaa", "bbbb")
        with self.assertRaises(deploy.DeployError):
            deploy.cmd_rollback(self.sftp, self.live, self.store, "nope", dry_run=False)

    def test_index_html_uploaded_last(self) -> None:
        order: list[str] = []
        put = self.sftp.put
        self.sftp.put = lambda l, r: (order.append(r), put(l, r))  # type: ignore[method-assign]
        self.deploy_seq("aaaa")
        self.assertTrue(order[-1].endswith("/index.html"))

    def test_release_name(self) -> None:
        now = datetime(2026, 12, 5, 1, 2, 3, tzinfo=timezone.utc)
        self.assertEqual(deploy.release_name({"sha": "0123456789abcdef"}, now), "20261205T010203Z-0123456789ab")
        self.assertEqual(deploy.release_name(None, now), "20261205T010203Z-unknown")


if __name__ == "__main__":
    unittest.main()
