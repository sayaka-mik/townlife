#!/usr/bin/env python3
"""
TownLife Autonomous Builder <-> Reviewer Development Loop.

Each cycle:
  1. Builder (Gemini Helium by default) implements 1 focused slice from LOOP_STATE.md / LOOP_REVIEW.md.
  2. Deterministic verifier (scripts/verify_game.py) checks JS syntax + headless Chromium runtime & screenshots.
     - If verification fails, Builder gets 1 targeted fix attempt before stopping cleanly.
  3. Git commit + tag + full standalone physical backup in ../backup/townlife_<version>_<timestamp>/.
  4. Optional opt-in GitHub push (--git-push) so live GitHub Pages updates right after each verified cycle.
  5. Reviewer / Game Director (Claude Opus 5.5 Low by default; Opus 5.5 Medium on final cycle, read-only plan mode)
     inspects diff, verify report, and screenshots, writing concrete feedback + next-cycle instructions to LOOP_REVIEW.md.
  6. Human-readable summary is appended to CHANGELOG_LOOP.md (and pushed if --git-push is enabled).

Usage:
  python3 scripts/auto_loop.py --cycles 5 --git-push
  python3 scripts/auto_loop.py --cycles 5 --git-push --dry-run
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

import backup_snapshot  # noqa: E402

LOG_DIR = PROJECT_ROOT / "loop_logs"
STATE_FILE = PROJECT_ROOT / "LOOP_STATE.md"
REVIEW_FILE = PROJECT_ROOT / "LOOP_REVIEW.md"
CHANGELOG_FILE = PROJECT_ROOT / "CHANGELOG_LOOP.md"

QUOTA_ERROR_PATTERNS = [
    r"quota",
    r"rate.?limit",
    r"resource_exhausted",
    r"429",
    r"usage limit",
    r"limit reached",
    r"too many requests",
    r"credit",
]


def now_str() -> str:
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def log_line(msg: str) -> None:
    print(f"[{now_str()}] {msg}", flush=True)


def run_cmd(
    args: list[str],
    cwd: Path = PROJECT_ROOT,
    timeout_sec: int | None = None,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        args,
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        check=False,
    )


def git_dirty() -> bool:
    r = run_cmd(["git", "status", "--porcelain"])
    return bool(r.stdout.strip())


def git_head_short() -> str:
    r = run_cmd(["git", "rev-parse", "--short", "HEAD"])
    return r.stdout.strip() or "unknown"


def git_current_branch() -> str:
    r = run_cmd(["git", "rev-parse", "--abbrev-ref", "HEAD"])
    return r.stdout.strip() or "main"


def git_has_remote(remote: str = "origin") -> bool:
    r = run_cmd(["git", "remote", "get-url", remote])
    return r.returncode == 0 and bool(r.stdout.strip())


def git_push_best_effort(remote: str = "origin", tag: str | None = None) -> bool:
    branch = git_current_branch()
    r = run_cmd(["git", "push", remote, branch], timeout_sec=120)
    if r.returncode != 0:
        log_line(f"[WARN] git push {remote} {branch} failed: {(r.stderr or r.stdout).strip()[:300]}")
        return False
    if tag:
        rt = run_cmd(["git", "push", remote, tag], timeout_sec=60)
        if rt.returncode != 0:
            log_line(f"[WARN] git push tag {tag} failed: {(rt.stderr or rt.stdout).strip()[:200]}")
    log_line(f"[PUSH] Pushed {branch}" + (f" + tag {tag}" if tag else "") + f" to {remote}")
    return True


def git_diff_stat(base_sha: str, target_sha: str = "HEAD") -> str:
    r = run_cmd(["git", "diff", "--stat", base_sha, target_sha])
    return r.stdout.strip()


def git_diff_patch(base_sha: str, target_sha: str = "HEAD", max_chars: int = 12000) -> str:
    r = run_cmd(["git", "diff", base_sha, target_sha, "--", "src", "index.html", "styles.css"])
    text = r.stdout
    if len(text) > max_chars:
        text = text[:max_chars] + f"\n\n... [diff truncated at {max_chars} chars] ..."
    return text.strip()


def next_version_index() -> int:
    """Find the next v0.<N> index from existing git tags."""
    r = run_cmd(["git", "tag", "--list", "v0.*"])
    max_n = 0
    for line in r.stdout.splitlines():
        m = re.match(r"^v0\.(\d+)", line.strip())
        if m:
            max_n = max(max_n, int(m.group(1)))
    return max_n + 1


def looks_like_quota_error(text: str) -> bool:
    lower = text.lower()
    return any(re.search(pat, lower) for pat in QUOTA_ERROR_PATTERNS)


def parse_duration_seconds(duration: str) -> int:
    m = re.fullmatch(r"(\d+)\s*([smh])", duration.strip().lower())
    if not m:
        return 900
    val = int(m.group(1))
    unit = m.group(2)
    return val * {"s": 1, "m": 60, "h": 3600}[unit]


def extract_builder_meta(output: str, fallback_slug: str) -> tuple[str, str]:
    """Extract VERSION_SLUG and SUMMARY lines from Builder's final response."""
    slug = fallback_slug
    summary = ""
    for line in output.splitlines():
        m_slug = re.match(r"^\s*VERSION_SLUG\s*:\s*(.+?)\s*$", line)
        if m_slug:
            slug = backup_snapshot.sanitize_slug(m_slug.group(1))[:36]
        m_sum = re.match(r"^\s*SUMMARY\s*:\s*(.+?)\s*$", line)
        if m_sum:
            summary = m_sum.group(1).strip()
    if not summary:
        summary = f"Autonomous cycle update ({slug})"
    return slug, summary


def run_agy(
    prompt: str,
    model: str,
    timeout_str: str,
    mode: str | None = None,
    log_path: Path | None = None,
    dry_run: bool = False,
) -> tuple[int, str, str]:
    cmd = [
        "agy",
        "-p",
        prompt,
        "--model",
        model,
        "--dangerously-skip-permissions",
        "--sandbox",
        "--disable-slash-commands",
        "--print-timeout",
        timeout_str,
    ]
    if mode:
        cmd.extend(["--mode", mode])

    if dry_run:
        log_line(
            f"[DRY-RUN] Would run: agy -p <{len(prompt)} chars> --model {model} "
            f"--mode {mode or 'default'} --print-timeout {timeout_str}"
        )
        if log_path:
            log_path.parent.mkdir(parents=True, exist_ok=True)
            log_path.write_text(f"[DRY-RUN PROMPT]\n{prompt}\n", encoding="utf-8")
        return 0, f"VERSION_SLUG: dry_run_sample\nSUMMARY: Dry-run sample output for {model}\n", ""

    timeout_sec = parse_duration_seconds(timeout_str) + 60
    start = time.time()
    try:
        proc = run_cmd(cmd, cwd=PROJECT_ROOT, timeout_sec=timeout_sec)
        rc, out, err = proc.returncode, proc.stdout, proc.stderr
    except subprocess.TimeoutExpired as exc:
        rc = 124
        out = (exc.stdout or "") if isinstance(exc.stdout, str) else ""
        err = f"Timed out after {timeout_sec}s"

    elapsed = time.time() - start
    if log_path:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        log_path.write_text(
            f"# Command model={model} mode={mode} rc={rc} elapsed={elapsed:.1f}s\n\n"
            f"## STDOUT\n{out}\n\n## STDERR\n{err}\n",
            encoding="utf-8",
        )
    return rc, out, err


def run_verify(label: str) -> tuple[bool, dict[str, Any], Path]:
    out_path = LOG_DIR / f"{label}_verify.json"
    proc = run_cmd(
        [sys.executable, str(SCRIPT_DIR / "verify_game.py"), "--label", label, "--out", str(out_path)],
        cwd=PROJECT_ROOT,
        timeout_sec=120,
    )
    data: dict[str, Any] = {"ok": False, "raw_stdout": proc.stdout[-1500:], "raw_stderr": proc.stderr[-1500:]}
    if out_path.exists():
        try:
            data = json.loads(out_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            pass
    return proc.returncode == 0 and bool(data.get("ok")), data, out_path


def build_builder_prompt(cycle_num: int, total_cycles: int, version_tag: str) -> str:
    has_review = REVIEW_FILE.exists() and bool(REVIEW_FILE.read_text(encoding="utf-8").strip())
    review_instruction = (
        "1) 먼저 `AGENTS.md`, `LOOP_STATE.md`, 그리고 직전 검수자가 남긴 `LOOP_REVIEW.md`를 읽으세요.\n"
        "   - `LOOP_STATE.md`의 현재 배치 미완료 항목 중 최상단 1개 항목을 기본 목표로 삼되, `LOOP_REVIEW.md`에 지정된 버그 수정/지시사항도 함께 반영하세요.\n"
        if has_review
        else "1) 먼저 `AGENTS.md`와 `LOOP_STATE.md`를 읽으세요.\n"
        "   - `LOOP_STATE.md`의 미완료 백로그 중 최상단 1개 항목만 이번 사이클 목표로 선택해 완결하세요.\n"
    )
    return f"""당신은 TownLife(3D 로우폴리 개척·구획 정리 타이쿤)의 **구현자(Builder)** 에이전트입니다.
현재 자동 개발 루프 **사이클 {cycle_num}/{total_cycles}** (`{version_tag}`)을 수행합니다.

### 작업 규칙 (필수)
{review_instruction}2) **범위 엄수**: 한 사이클에 욕심내서 여러 항목을 다 하지 마세요. **딱 1개의 로드맵 항목(예: B1, B2...) + 직전 검수의 경미한 버그 수정**만 깔끔하게 끝까지 작동하도록 완성하세요.
3) **절대 금지**:
   - `../openworldgame/`은 절대 수정하지 마세요.
   - `AGENTS.md`가 금지한 요소(전투/몬스터/스태미나 고갈 페널티/복잡한 컨베이어 자동화/빌드 도구 도입)를 넣지 마세요.
   - Zero-Build Native ES Modules (`index.html` + `src/*.js`) 및 모바일 가로 화면(`100vw × 100dvh`) 호환을 유지하세요.
   - `git commit`, `git push`, `../backup` 복사는 외부 파이썬 루프가 자동 처리하므로 직접 실행하지 마세요.
4) **자체 검증**:
   - 수정이 끝나면 반드시 `python3 scripts/verify_game.py --quick`을 실행해 모든 JS 문법 오류가 0건인지 확인하세요.
   - 기존 세이브(`townlife_save_v1`)와의 하위 호환성을 반드시 유지하세요.
   - `LOOP_STATE.md`의 체크박스와 사이클 작업 기록을 최신 상태로 갱신하세요.
5) **최종 응답 형식 (반드시 마지막 2줄에 포함)**:
   - 변경 내용을 대표하는 짧은 영문 슬러그와 한국어 1줄 요약을 아래 형식으로 출력하세요:
VERSION_SLUG: <short_english_slug_like_morning_report_and_balance>
SUMMARY: <이번 사이클에 구현/수정한 핵심 내용 한국어 1~2문장 요약>
"""


def build_fix_prompt(cycle_num: int, verify_json: dict[str, Any]) -> str:
    err_dump = json.dumps(verify_json, ensure_ascii=False, indent=2)[:5000]
    return f"""TownLife 자동 루프 사이클 {cycle_num}의 구현 후 자동 검증(`scripts/verify_game.py`)이 실패했습니다.
아래 검증 리포트의 오류를 즉시 수정하고 `python3 scripts/verify_game.py --quick`이 통과하는지 확인하세요.
새로운 기능을 추가하지 말고 **오직 검증 실패 원인만** 최소 수정으로 해결하세요.

```json
{err_dump}
```

마지막 2줄에 아래 형식을 유지하세요:
VERSION_SLUG: <same_or_updated_short_slug>
SUMMARY: <수정 내용 포함 한국어 1문장 요약>
"""


def build_reviewer_prompt(
    cycle_num: int,
    total_cycles: int,
    version_tag: str,
    builder_summary: str,
    diff_stat: str,
    diff_patch: str,
    verify_json: dict[str, Any],
    backup_path: str,
) -> str:
    verify_compact = json.dumps(verify_json, ensure_ascii=False, indent=2)[:4000]
    desktop_shot = f"loop_logs/screenshots/cycle_{cycle_num}_desktop.png"
    mobile_shot = f"loop_logs/screenshots/cycle_{cycle_num}_mobile.png"
    map_shot = f"loop_logs/screenshots/cycle_{cycle_num}_map_modal.png"
    is_last = cycle_num >= total_cycles

    next_section = (
        "이번이 이번 배치의 마지막 사이클입니다. 사용자가 복귀해 직접 플레이할 때 확인하면 좋을 포인트와, 다음 배치 추천 작업 2개를 정리하세요."
        if is_last
        else f"다음 사이클({cycle_num + 1}/{total_cycles})에서 Builder가 수행할 **구체적이고 작은 목표 1개**(`LOOP_STATE.md` 다음 미완료 항목 기준 + 이번에 발견한 버그 수정 포함, 완료 기준 3줄 이내)를 명확히 지시하세요."
    )

    return f"""당신은 TownLife(3D 개척·구획 정리 타이쿤)의 **검수자 겸 게임 디렉터(Reviewer)**입니다.
현재 읽기 전용 모드로 동작하며, 파일은 수정하지 말고 **간결하고 날카로운 마크다운 검수 리포트**만 출력하세요. (쿼터 절약을 위해 불필요한 전체 코드 스캔은 피하고, 제공된 diff·검증 결과·스크린샷 위주로 판단하세요.)

### 이번 사이클 정보
- 버전: `{version_tag}` (사이클 {cycle_num}/{total_cycles})
- Builder 요약: {builder_summary}
- 물리 백업 경로: `{backup_path}`

### 1) 확인해야 할 파일 (필요 최소한만 읽기)
- `AGENTS.md` (핵심 방향성/금지 규칙 위반 여부 확인)
- `LOOP_STATE.md` (남은 백로그 확인)
- 스크린샷 3장 (시각·UI 깨짐/모바일 가로 레이아웃 확인):
  - `{desktop_shot}`
  - `{mobile_shot}`
  - `{map_shot}`

### 2) 자동 검증 결과 (`verify_game.py`)
```json
{verify_compact}
```

### 3) 이번 사이클 변경 통계 (`git diff --stat`)
```
{diff_stat or "(no stat)"}
```

### 4) 이번 사이클 주요 코드 Diff
```diff
{diff_patch or "(no diff)"}
```

### 출력 형식 (한국어, 간결하게)
1. **판정**: PASS / NEEDS_FIX (치명적 버그·렌더링 깨짐·세이브 누락·AGENTS.md 위반 여부)
2. **타이쿤 재미·밸런스·UX 피드백** (3~5개 불릿 — 게임성·경제 루프·조작감·모바일 가로 레이아웃 위주)
3. **다음 사이클 지시사항**: {next_section}
"""


def append_changelog(
    version_tag: str,
    commit_sha: str,
    backup_path: str,
    summary: str,
    verify_ok: bool,
    verify_json: dict[str, Any],
    review_excerpt: str,
    cycle_num: int,
    pushed: bool = False,
) -> None:
    desktop_shot = f"loop_logs/screenshots/cycle_{cycle_num}_desktop.png"
    mobile_shot = f"loop_logs/screenshots/cycle_{cycle_num}_mobile.png"
    browser = verify_json.get("browser") or {}
    d_metrics = (browser.get("desktop") or {}).get("metrics") or {}
    m_metrics = (browser.get("mobile") or {}).get("metrics") or {}
    push_note = " (GitHub 푸시 완료)" if pushed else ""

    entry = f"""
## {version_tag} ({datetime.datetime.now().strftime("%Y-%m-%d %H:%M")})
- **핵심 변경**: {summary}
- **Git 커밋**: `{commit_sha}`{push_note}
- **물리 백업 폴더**: `{backup_path}`
- **자동 검증**: {"✅ 통과" if verify_ok else "⚠️ 주의/실패"} (JS {verify_json.get("syntax", {}).get("checked_files", "?")}개 검사, Desktop canvas `{d_metrics.get("canvasWidth", "?")}×{d_metrics.get("canvasHeight", "?")}`, Mobile overflowX=`{m_metrics.get("overflowX", "?")}`)
- **스크린샷**: `{desktop_shot}`, `{mobile_shot}`

### 검수자(Reviewer) 요약
{review_excerpt.strip() or "(검수 생략 또는 실패)"}

---
"""
    with CHANGELOG_FILE.open("a", encoding="utf-8") as f:
        f.write(entry)


def print_usage_best_effort() -> None:
    try:
        r = run_cmd(["agy", "usage"], timeout_sec=15)
        if r.returncode == 0 and r.stdout.strip():
            log_line("=== Current agy usage ===")
            print(r.stdout.strip(), flush=True)
    except Exception:
        pass


def main() -> int:
    parser = argparse.ArgumentParser(description="TownLife autonomous Builder <-> Reviewer loop")
    parser.add_argument("--cycles", type=int, default=5, help="Number of cycles to run (default: 5)")
    parser.add_argument("--builder-model", default="gemini-helium-high", help="Model ID for Builder")
    parser.add_argument(
        "--reviewer-model",
        default="gemini-4-neon-medium",
        help="Model ID for Reviewer (cycles 1..N-1; default: gemini-4-neon-medium to conserve Claude quota)",
    )
    parser.add_argument(
        "--final-reviewer-model",
        default="claude-opus-5-5-medium",
        help="Model ID for Reviewer on the final cycle (default: claude-opus-5-5-medium)",
    )
    parser.add_argument(
        "--fallback-reviewer-model",
        default="gemini-4-neon-high",
        help="Fallback Reviewer model if final/primary Reviewer hits quota (default: gemini-4-neon-high)",
    )
    parser.add_argument("--builder-timeout", default="12m", help="Per-turn timeout for Builder (default: 12m)")
    parser.add_argument("--reviewer-timeout", default="6m", help="Per-turn timeout for Reviewer (default: 6m)")
    parser.add_argument("--backup-dir", default=str(PROJECT_ROOT.parent / "backup"), help="Physical backup root")
    parser.add_argument(
        "--git-push",
        action="store_true",
        help="Opt-in: push verified commits & tags to origin after each cycle (for live GitHub Pages)",
    )
    parser.add_argument("--git-remote", default="origin", help="Git remote name when --git-push is set")
    parser.add_argument("--skip-reviewer", action="store_true", help="Run Builder + verify + backup only")
    parser.add_argument("--dry-run", action="store_true", help="Print steps and prompts without invoking agy")
    args = parser.parse_args()

    LOG_DIR.mkdir(parents=True, exist_ok=True)
    backup_root = Path(args.backup_dir).resolve()

    log_line("============================================================")
    log_line(f"TownLife Auto Loop Start | cycles={args.cycles} | dry_run={args.dry_run} | git_push={args.git_push}")
    log_line(f"Builder  : {args.builder_model} (timeout={args.builder_timeout})")
    log_line(f"Reviewer : {args.reviewer_model} (final={args.final_reviewer_model}, timeout={args.reviewer_timeout})")
    log_line(f"Backup   : {backup_root}")
    log_line("============================================================")

    if args.git_push and not git_has_remote(args.git_remote):
        log_line(f"[ERROR] --git-push requested, but git remote '{args.git_remote}' is not configured.")
        return 2

    if not args.dry_run and git_dirty():
        log_line("Working tree has uncommitted changes before start. Please commit or stash first.")
        return 2

    start_ver_idx = next_version_index()

    for idx in range(1, args.cycles + 1):
        ver_num = start_ver_idx + idx - 1
        version_prefix = f"v0.{ver_num}"
        base_sha = git_head_short()
        reviewer_model = args.final_reviewer_model if idx == args.cycles else args.reviewer_model
        log_line(f"\n>>> [Cycle {idx}/{args.cycles}] Starting {version_prefix} (base={base_sha})")

        # 1. Builder turn
        b_prompt = build_builder_prompt(idx, args.cycles, version_prefix)
        b_log = LOG_DIR / f"cycle_{idx}_builder.log"
        log_line(f"[Cycle {idx}] Running Builder ({args.builder_model})...")
        rc, out, err = run_agy(
            prompt=b_prompt,
            model=args.builder_model,
            timeout_str=args.builder_timeout,
            mode=None,
            log_path=b_log,
            dry_run=args.dry_run,
        )
        combined = f"{out}\n{err}"
        if rc != 0:
            log_line(f"[Cycle {idx}] Builder exited with rc={rc}. See {b_log}")
            if looks_like_quota_error(combined):
                log_line("[STOP] Quota or rate limit detected during Builder turn. Stopping cleanly.")
            return 1

        slug, summary = extract_builder_meta(out, fallback_slug=f"cycle{idx}")
        version_tag = f"{version_prefix}_{slug}"
        log_line(f"[Cycle {idx}] Builder finished -> {version_tag} | {summary}")

        if not args.dry_run and not git_dirty():
            log_line(f"[Cycle {idx}] No file changes detected after Builder turn. Stopping cleanly.")
            return 0

        # 2. Deterministic verification
        log_line(f"[Cycle {idx}] Running verify_game.py...")
        verify_ok, verify_json, _verify_path = run_verify(f"cycle_{idx}")

        # 2b. One targeted fix retry if verification failed
        if not verify_ok and not args.dry_run:
            log_line(f"[Cycle {idx}] Verification FAILED. Giving Builder 1 targeted fix attempt...")
            fix_prompt = build_fix_prompt(idx, verify_json)
            fix_log = LOG_DIR / f"cycle_{idx}_builder_fix.log"
            rc_fix, out_fix, err_fix = run_agy(
                prompt=fix_prompt,
                model=args.builder_model,
                timeout_str="8m",
                mode=None,
                log_path=fix_log,
                dry_run=False,
            )
            if rc_fix != 0 and looks_like_quota_error(f"{out_fix}\n{err_fix}"):
                log_line("[STOP] Quota or rate limit detected during Builder fix turn. Stopping cleanly.")
                return 1
            slug2, summary2 = extract_builder_meta(out_fix, fallback_slug=slug)
            slug = slug2 or slug
            summary = summary2 or summary
            version_tag = f"{version_prefix}_{slug}"
            verify_ok, verify_json, _verify_path = run_verify(f"cycle_{idx}_after_fix")

        if not verify_ok and not args.dry_run:
            log_line(f"[Cycle {idx}] Verification still failed after retry. Saving WIP commit & stopping loop safely.")
            run_cmd(["git", "add", "-A"])
            run_cmd(["git", "commit", "-m", f"{version_prefix}-wip: {summary} (verify failed)"])
            append_changelog(
                version_tag=f"{version_tag} (VERIFY FAILED - WIP)",
                commit_sha=git_head_short(),
                backup_path="(생략 - 검증 실패)",
                summary=summary,
                verify_ok=False,
                verify_json=verify_json,
                review_excerpt="자동 검증 실패로 안전 중단되었습니다. `loop_logs/`를 확인해 주세요.",
                cycle_num=idx,
                pushed=False,
            )
            run_cmd(["git", "add", "CHANGELOG_LOOP.md"])
            run_cmd(["git", "commit", "-m", f"docs: record cycle {idx} verify failure"])
            return 1

        # 3. Git commit + Tag + Physical Backup in ../backup/ (+ optional push)
        diff_stat = ""
        diff_patch = ""
        commit_sha = base_sha
        backup_path_str = "(dry-run)"
        git_tag = version_tag.replace("_", "-", 1)
        pushed_code = False

        if not args.dry_run:
            run_cmd(["git", "add", "-A"])
            c_res = run_cmd(["git", "commit", "-m", f"{version_tag}: {summary}"])
            if c_res.returncode != 0:
                log_line(f"[Cycle {idx}] git commit failed: {c_res.stderr}")
                return 1
            commit_sha = git_head_short()
            run_cmd(["git", "tag", "-f", git_tag])
            diff_stat = git_diff_stat(base_sha, commit_sha)
            diff_patch = git_diff_patch(base_sha, commit_sha)

            log_line(f"[Cycle {idx}] Creating physical backup in {backup_root}...")
            dest = backup_snapshot.create_snapshot(
                version=version_tag,
                summary=summary,
                backup_root=backup_root,
                include_timestamp=True,
            )
            backup_path_str = str(dest)
            log_line(f"[Cycle {idx}] Physical backup saved -> {backup_path_str}")

            if args.git_push:
                pushed_code = git_push_best_effort(args.git_remote, tag=git_tag)
        else:
            log_line(f"[DRY-RUN] Would git commit & copy backup to {backup_root}/townlife_{version_tag}_<ts>")
            if args.git_push:
                log_line(f"[DRY-RUN] Would git push {args.git_remote} main + tag {git_tag}")

        # 4. Reviewer turn (read-only plan mode)
        review_text = ""
        if not args.skip_reviewer:
            r_prompt = build_reviewer_prompt(
                cycle_num=idx,
                total_cycles=args.cycles,
                version_tag=version_tag,
                builder_summary=summary,
                diff_stat=diff_stat,
                diff_patch=diff_patch,
                verify_json=verify_json,
                backup_path=backup_path_str,
            )
            r_log = LOG_DIR / f"cycle_{idx}_reviewer.log"
            log_line(f"[Cycle {idx}] Running Reviewer ({reviewer_model}, read-only plan mode)...")
            rc_r, out_r, err_r = run_agy(
                prompt=r_prompt,
                model=reviewer_model,
                timeout_str=args.reviewer_timeout,
                mode="plan",
                log_path=r_log,
                dry_run=args.dry_run,
            )
            if rc_r != 0:
                log_line(f"[Cycle {idx}] Reviewer ({reviewer_model}) exited with rc={rc_r}. See {r_log}")
                if looks_like_quota_error(f"{out_r}\n{err_r}") and args.fallback_reviewer_model and args.fallback_reviewer_model != reviewer_model:
                    log_line(f"[Cycle {idx}] Retrying Reviewer with fallback model ({args.fallback_reviewer_model})...")
                    fb_log = LOG_DIR / f"cycle_{idx}_reviewer_fallback.log"
                    rc_r, out_r, err_r = run_agy(
                        prompt=r_prompt,
                        model=args.fallback_reviewer_model,
                        timeout_str=args.reviewer_timeout,
                        mode="plan",
                        log_path=fb_log,
                        dry_run=args.dry_run,
                    )
            if rc_r != 0:
                log_line(f"[Cycle {idx}] Reviewer failed with rc={rc_r}.")
                if looks_like_quota_error(f"{out_r}\n{err_r}"):
                    log_line("[STOP] Quota or rate limit detected during Reviewer turn.")
                    if not args.dry_run:
                        append_changelog(
                            version_tag=version_tag,
                            commit_sha=commit_sha,
                            backup_path=backup_path_str,
                            summary=summary,
                            verify_ok=verify_ok,
                            verify_json=verify_json,
                            review_excerpt="(Reviewer 쿼터 한도로 검수 생략 — Builder 변경 및 백업은 정상 완료)",
                            cycle_num=idx,
                            pushed=pushed_code,
                        )
                        run_cmd(["git", "add", "CHANGELOG_LOOP.md"])
                        run_cmd(["git", "commit", "-m", f"docs: changelog for {version_tag}"])
                        if args.git_push:
                            git_push_best_effort(args.git_remote)
                    return 0
            else:
                review_text = out_r.strip()
                if not args.dry_run:
                    REVIEW_FILE.write_text(
                        f"# TownLife Reviewer Feedback (after {version_tag})\n\n{review_text}\n",
                        encoding="utf-8",
                    )
                    (LOG_DIR / f"cycle_{idx}_review.md").write_text(review_text + "\n", encoding="utf-8")

        # 5. Append human-readable changelog & keep working tree clean
        if not args.dry_run:
            append_changelog(
                version_tag=version_tag,
                commit_sha=commit_sha,
                backup_path=backup_path_str,
                summary=summary,
                verify_ok=verify_ok,
                verify_json=verify_json,
                review_excerpt=review_text[:2000],
                cycle_num=idx,
                pushed=pushed_code,
            )
            doc_files = [str(p.name) for p in (CHANGELOG_FILE, REVIEW_FILE, STATE_FILE) if p.exists()]
            if doc_files:
                run_cmd(["git", "add", *doc_files])
            if git_dirty():
                run_cmd(["git", "commit", "-m", f"docs: review & changelog for {version_tag}"])
                if args.git_push:
                    git_push_best_effort(args.git_remote)

        log_line(f"<<< [Cycle {idx}/{args.cycles}] Completed {version_tag}!")

    log_line("\n============================================================")
    log_line("All requested cycles completed! Open CHANGELOG_LOOP.md to inspect results.")
    log_line("============================================================")
    if not args.dry_run:
        print_usage_best_effort()
    return 0


if __name__ == "__main__":
    sys.exit(main())
