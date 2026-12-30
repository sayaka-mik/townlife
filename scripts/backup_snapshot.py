#!/usr/bin/env python3
"""
Create a full, standalone playable physical backup snapshot of TownLife in ../backup/.

Usage:
  python3 scripts/backup_snapshot.py --version v0.0_prototype --summary "Initial prototype baseline"
"""

from __future__ import annotations

import argparse
import datetime
import re
import shutil
import subprocess
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BACKUP_ROOT = PROJECT_ROOT.parent / "backup"
IGNORE_NAMES = {".git", "__pycache__", ".DS_Store", "node_modules", "loop_logs"}


def sanitize_slug(text: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9._-]+", "_", text.strip())
    slug = re.sub(r"_+", "_", slug).strip("_")
    return slug or "snapshot"


def git_info() -> dict[str, str]:
    def run_git(args: list[str]) -> str:
        try:
            r = subprocess.run(
                ["git", *args],
                cwd=PROJECT_ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            return r.stdout.strip()
        except OSError:
            return ""

    return {
        "commit": run_git(["rev-parse", "--short", "HEAD"]) or "unknown",
        "branch": run_git(["rev-parse", "--abbrev-ref", "HEAD"]) or "unknown",
        "last_msg": run_git(["log", "-1", "--pretty=%s"]) or "",
        "diff_stat": run_git(["show", "--stat", "--oneline", "HEAD"]) or "",
    }


def create_snapshot(
    version: str,
    summary: str = "",
    backup_root: Path = DEFAULT_BACKUP_ROOT,
    include_timestamp: bool = True,
) -> Path:
    backup_root.mkdir(parents=True, exist_ok=True)
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    safe_ver = sanitize_slug(version)
    folder_name = f"townlife_{safe_ver}_{ts}" if include_timestamp else f"townlife_{safe_ver}"
    dest = backup_root / folder_name

    if dest.exists():
        dest = backup_root / f"townlife_{safe_ver}_{ts}"

    def ignore_fn(_src: str, names: list[str]) -> set[str]:
        return {n for n in names if n in IGNORE_NAMES or n.endswith(".pyc")}

    shutil.copytree(PROJECT_ROOT, dest, ignore=ignore_fn)

    info = git_info()
    meta_lines = [
        f"Snapshot Folder : {dest.name}",
        f"Created At      : {datetime.datetime.now().isoformat(timespec='seconds')}",
        f"Version Label   : {version}",
        f"Git Branch      : {info['branch']}",
        f"Git Commit      : {info['commit']} — {info['last_msg']}",
        "",
        "=== Summary ===",
        summary.strip() or "(no summary provided)",
        "",
        "=== How to play this exact version ===",
        f"cd {dest}",
        "python3 -m http.server 8080",
        "# Then open http://127.0.0.1:8080 in your browser",
        "",
        "=== Git Commit Stat ===",
        info["diff_stat"],
        "",
    ]
    (dest / "SNAPSHOT_INFO.txt").write_text("\n".join(meta_lines), encoding="utf-8")
    return dest


def main() -> int:
    parser = argparse.ArgumentParser(description="Create a playable physical backup of TownLife in ../backup/")
    parser.add_argument("--version", required=True, help="Version label (e.g. v0.0_prototype, v0.1_cycle1_crops)")
    parser.add_argument("--summary", default="", help="Human-readable summary of changes in this version")
    parser.add_argument("--backup-dir", default=str(DEFAULT_BACKUP_ROOT), help="Destination backup directory")
    parser.add_argument("--no-timestamp", action="store_true", help="Omit timestamp suffix from folder name")
    args = parser.parse_args()

    dest = create_snapshot(
        version=args.version,
        summary=args.summary,
        backup_root=Path(args.backup_dir),
        include_timestamp=not args.no_timestamp,
    )
    print(f"BACKUP_OK: {dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
