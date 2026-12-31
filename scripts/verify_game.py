#!/usr/bin/env python3
"""
Automated verification for TownLife (static JS syntax check + Playwright headless runtime check).

Usage:
  python3 scripts/verify_game.py --quick
  python3 scripts/verify_game.py --label cycle_1 --out loop_logs/cycle_1_verify.json
"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import socketserver
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SCREENSHOT_DIR = PROJECT_ROOT / "loop_logs" / "screenshots"


def check_js_syntax() -> dict[str, Any]:
    js_files = sorted((PROJECT_ROOT / "src").rglob("*.js"))
    failures: list[dict[str, str]] = []
    for path in js_files:
        proc = subprocess.run(
            ["node", "--check", str(path)],
            cwd=PROJECT_ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            failures.append(
                {
                    "file": str(path.relative_to(PROJECT_ROOT)),
                    "error": (proc.stderr or proc.stdout).strip()[:800],
                }
            )
    return {
        "checked_files": len(js_files),
        "ok": len(failures) == 0,
        "failures": failures,
    }


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def run_browser_check(label: str, wait_ms: int = 2500) -> dict[str, Any]:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        return {"ok": False, "skipped": True, "reason": f"Playwright import failed: {exc}"}

    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    handler = functools.partial(QuietHandler, directory=str(PROJECT_ROOT))
    httpd = ReusableTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()

    url = f"http://127.0.0.1:{port}/index.html"
    report: dict[str, Any] = {
        "ok": True,
        "url": url,
        "desktop": {},
        "mobile": {},
        "local_http_errors": [],
        "external_network_notes": [],
    }

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                    "--no-sandbox",
                ],
            )

            for mode_name, viewport in [
                ("desktop", {"width": 1280, "height": 720}),
                ("mobile", {"width": 844, "height": 390}),
            ]:
                context = browser.new_context(viewport=viewport)
                page = context.new_page()

                console_errors: list[str] = []
                page_errors: list[str] = []
                local_failed: list[str] = []
                external_failed: list[str] = []

                def on_console(msg: Any) -> None:
                    if msg.type == "error":
                        console_errors.append(msg.text[:400])

                def on_pageerror(err: Any) -> None:
                    page_errors.append(str(err)[:400])

                def on_response(resp: Any) -> None:
                    if resp.status >= 400:
                        entry = f"{resp.status} {resp.url}"
                        if "127.0.0.1" in resp.url:
                            local_failed.append(entry)
                        else:
                            external_failed.append(entry)

                def on_requestfailed(req: Any) -> None:
                    failure = str(req.failure or "")
                    # Chromium aborts in-flight streaming audio fetches on page.reload()/close();
                    # real missing/broken audio files still fail via on_response (HTTP >= 400) or non-abort errors.
                    if (
                        "127.0.0.1" in req.url
                        and failure == "net::ERR_ABORTED"
                        and (
                            req.resource_type == "media"
                            or req.url.split("?", 1)[0].lower().endswith((".mp3", ".ogg", ".wav", ".m4a"))
                        )
                    ):
                        return
                    entry = f"FAILED {req.url} ({req.failure})"
                    if "127.0.0.1" in req.url:
                        local_failed.append(entry)
                    else:
                        external_failed.append(entry)

                page.on("console", on_console)
                page.on("pageerror", on_pageerror)
                page.on("response", on_response)
                page.on("requestfailed", on_requestfailed)

                page.goto(url, wait_until="domcontentloaded", timeout=20000)
                page.wait_for_timeout(wait_ms)

                metrics = page.evaluate(
                    """() => {
                        const canvas = document.getElementById('game-canvas');
                        const rect = canvas ? canvas.getBoundingClientRect() : null;
                        const textOf = (id) => {
                            const el = document.getElementById(id);
                            return el ? el.textContent.trim() : null;
                        };
                        const hb = document.getElementById('hotbar');
                        const joy = document.getElementById('mobile-joystick-zone');
                        const useBtn = document.getElementById('btn-mobile-use');
                        const hbRect = hb ? hb.getBoundingClientRect() : null;
                        const joyRect = joy ? joy.getBoundingClientRect() : null;
                        const useRect = useBtn ? useBtn.getBoundingClientRect() : null;
                        const overlaps = (a, b) => {
                            if (!a || !b || a.width <= 0 || b.width <= 0) return false;
                            return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
                        };
                        return {
                            title: document.title,
                            canvasWidth: rect ? Math.round(rect.width) : 0,
                            canvasHeight: rect ? Math.round(rect.height) : 0,
                            overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
                            hudGold: textOf('hud-gold'),
                            hudParcels: textOf('hud-parcels'),
                            hudDay: textOf('hud-day-text'),
                            hudTool: textOf('hud-tool-range'),
                            hotbarCount: document.querySelectorAll('#hotbar .hotbar-slot, .hotbar-slot').length,
                            hotbarTotalButtons: document.querySelectorAll('#hotbar button').length,
                            hotbarOverlapsJoystick: overlaps(hbRect, joyRect),
                            hotbarOverlapsUseBtn: overlaps(hbRect, useRect),
                        };
                    }"""
                )

                shot_path = SCREENSHOT_DIR / f"{label}_{mode_name}.png"
                page.screenshot(path=str(shot_path))

                # Test opening the World Map modal via button click on BOTH desktop and mobile
                map_modal_opened = None
                map_modal_screenshot = None
                obelisk_list_text = None
                obelisk_count_text = None
                parcel_panel_text = None
                try:
                    btn = page.locator("#btn-map")
                    if btn.count() > 0:
                        btn.click(timeout=2000)
                        page.wait_for_selector("#world-map-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(450)
                        map_info = page.evaluate(
                            """() => {
                                const m = document.getElementById('world-map-modal');
                                const obList = document.getElementById('map-obelisk-list');
                                const obCount = document.getElementById('map-obelisk-count');
                                const pp = document.getElementById('map-parcel-panel');
                                return {
                                    opened: !!m && !m.classList.contains('hidden'),
                                    obeliskListText: obList ? obList.textContent.trim() : null,
                                    obeliskCountText: obCount ? obCount.textContent.trim() : null,
                                    parcelPanelText: pp ? pp.textContent.replace(/\\s+/g, ' ').trim() : null,
                                };
                            }"""
                        )
                        map_modal_opened = map_info["opened"]
                        obelisk_list_text = map_info["obeliskListText"]
                        obelisk_count_text = map_info["obeliskCountText"]
                        parcel_panel_text = map_info["parcelPanelText"]
                        map_shot = (
                            SCREENSHOT_DIR / f"{label}_map_modal.png"
                            if mode_name == "desktop"
                            else SCREENSHOT_DIR / f"{label}_{mode_name}_map_modal.png"
                        )
                        page.screenshot(path=str(map_shot))
                        map_modal_screenshot = str(map_shot.relative_to(PROJECT_ROOT))
                        if mode_name == "desktop":
                            page.keyboard.press("Escape")
                        else:
                            page.locator("#map-close-btn").click(timeout=2000)
                        page.wait_for_timeout(180)
                except Exception:
                    map_modal_opened = False

                # Check '?' Guide Modal open, tutorial tab switch & close on BOTH desktop and mobile
                guide_modal_opened = None
                guide_modal_screenshot = None
                guide_tutorial_tab_ok = None
                guide_seasons_tab_ok = None
                guide_miyo_tab_ok = None
                tutorial_info = None
                try:
                    tutorial_info = page.evaluate(
                        """() => {
                            const card = document.getElementById('hud-tutorial-card');
                            const qt = document.getElementById('hud-quest-tracker');
                            const hb = document.getElementById('hotbar');
                            const joy = document.getElementById('mobile-joystick-zone');
                            const dc = document.getElementById('day-chip') || document.getElementById('hud-day-chip');
                            const tb = document.getElementById('quick-toolbar');
                            const overlaps = (a, b) => {
                                if (!a || !b) return false;
                                if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
                                return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
                            };
                            const cRect = card ? card.getBoundingClientRect() : null;
                            const visible = !!card && !card.classList.contains('hidden');
                            return {
                                visible,
                                stepText: document.getElementById('tut-step-badge')?.textContent?.trim() || null,
                                labelText: document.getElementById('tut-text')?.textContent?.trim() || null,
                                rewardText: document.getElementById('tut-reward')?.textContent?.trim() || null,
                                rect: cRect ? { x: Math.round(cRect.left), y: Math.round(cRect.top), w: Math.round(cRect.width), h: Math.round(cRect.height) } : null,
                                overlapsQuest: visible && overlaps(cRect, qt?.getBoundingClientRect()),
                                overlapsHotbar: visible && overlaps(cRect, hb?.getBoundingClientRect()),
                                overlapsJoystick: visible && overlaps(cRect, joy?.getBoundingClientRect()),
                                overlapsDayChip: visible && overlaps(cRect, dc?.getBoundingClientRect()),
                                overlapsToolbar: visible && overlaps(cRect, tb?.getBoundingClientRect()),
                            };
                        }"""
                    )
                    guide_btn = page.locator("#btn-guide")
                    if guide_btn.count() > 0:
                        guide_btn.click(timeout=2000)
                        page.wait_for_selector("#guide-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(250)
                        guide_modal_opened = page.evaluate(
                            "() => { const m = document.getElementById('guide-modal'); return !!m && !m.classList.contains('hidden'); }"
                        )
                        guide_shot = (
                            SCREENSHOT_DIR / f"{label}_guide_modal.png"
                            if mode_name == "desktop"
                            else SCREENSHOT_DIR / f"{label}_{mode_name}_guide_modal.png"
                        )
                        page.screenshot(path=str(guide_shot))
                        guide_modal_screenshot = str(guide_shot.relative_to(PROJECT_ROOT))
                        # Switch to tutorial & seasons tabs and verify checklist + season events render
                        tut_tab = page.locator("[data-guide-tab='tutorial']")
                        if tut_tab.count() > 0:
                            tut_tab.click(timeout=1500)
                            page.wait_for_timeout(150)
                            guide_tutorial_tab_ok = page.evaluate(
                                "() => document.querySelectorAll('#guide-body .gd-step-row').length === 7"
                            )
                        seasons_tab = page.locator("[data-guide-tab='seasons']")
                        guide_seasons_tab_ok = False
                        if seasons_tab.count() > 0:
                            seasons_tab.click(timeout=1500)
                            page.wait_for_timeout(150)
                            guide_seasons_tab_ok = page.evaluate(
                                "() => (document.getElementById('guide-body')?.textContent || '').includes('개척 박람회') && (document.getElementById('guide-body')?.textContent || '').includes('혹한기')"
                            )
                        miyo_tab = page.locator("[data-guide-tab='miyo']")
                        guide_miyo_tab_ok = False
                        if miyo_tab.count() > 0:
                            miyo_tab.click(timeout=1500)
                            page.wait_for_timeout(150)
                            guide_miyo_tab_ok = page.evaluate(
                                "() => (document.getElementById('guide-body')?.textContent || '').includes('동행 보조') && (document.getElementById('guide-body')?.textContent || '').includes('구획 전담') && (document.getElementById('guide-body')?.textContent || '').includes('산책 동행')"
                            )
                        if mode_name == "desktop":
                            page.keyboard.press("Escape")
                        else:
                            page.locator("#guide-close-btn").click(timeout=2000)
                        page.wait_for_timeout(160)
                except Exception:
                    guide_modal_opened = False
                    guide_seasons_tab_ok = False
                    guide_miyo_tab_ok = False

                # Check Calendar HUD chip overlap & Annual Calendar modal open/close on BOTH desktop and mobile
                calendar_modal_opened = None
                calendar_modal_screenshot = None
                day_chip_overlap = None
                try:
                    day_chip_overlap = page.evaluate(
                        """() => {
                            const dc = document.getElementById('hud-day-chip');
                            const res = document.querySelector('.resource-pill');
                            const tb = document.getElementById('quick-toolbar');
                            const overlaps = (a, b) => {
                                if (!a || !b) return false;
                                if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
                                return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
                            };
                            const dRect = dc ? dc.getBoundingClientRect() : null;
                            return {
                                text: dc ? dc.textContent.replace(/\\s+/g, ' ').trim() : null,
                                hasChevron: Boolean(dc && dc.querySelector('.day-chevron')),
                                overlapsResource: overlaps(dRect, res?.getBoundingClientRect()),
                                overlapsToolbar: overlaps(dRect, tb?.getBoundingClientRect()),
                            };
                        }"""
                    )
                    cal_chip = page.locator("#hud-day-chip")
                    if cal_chip.count() > 0:
                        cal_chip.click(timeout=2000)
                        page.wait_for_selector("#calendar-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(250)
                        calendar_modal_opened = page.evaluate(
                            "() => document.querySelectorAll('#cal-modal-body .cal-week-cell').length === 16"
                        )
                        cal_shot = (
                            SCREENSHOT_DIR / f"{label}_calendar_modal.png"
                            if mode_name == "desktop"
                            else SCREENSHOT_DIR / f"{label}_{mode_name}_calendar_modal.png"
                        )
                        page.screenshot(path=str(cal_shot))
                        calendar_modal_screenshot = str(cal_shot.relative_to(PROJECT_ROOT))
                        if mode_name == "desktop":
                            page.keyboard.press("Escape")
                        else:
                            page.locator("#cal-close-btn").click(timeout=2000)
                        page.wait_for_timeout(160)
                except Exception:
                    calendar_modal_opened = False

                # Check hotbar tab toggle (all 4 tabs, 10 buttons, non-overlap) & capture screenshots
                hotbar_tab_switched = None
                hotbar_infra_screenshot = None
                hotbar_all_tabs_ok = None
                try:
                    tab_btn = page.locator("#hotbar-tab-btn")
                    if tab_btn.count() > 0:
                        before_lbl = tab_btn.inner_text()
                        tab_btn.click(timeout=3000)
                        page.wait_for_timeout(180)
                        after_lbl = tab_btn.inner_text()
                        hotbar_tab_switched = before_lbl != after_lbl
                        tab_shot = SCREENSHOT_DIR / f"{label}_{mode_name}_hotbar_infra.png"
                        page.screenshot(path=str(tab_shot))
                        hotbar_infra_screenshot = str(tab_shot.relative_to(PROJECT_ROOT))
                        # Cycle through water (2) and decor (3) and verify 10 buttons + non-overlap on every tab
                        checks_ok = True
                        for step_tab in [2, 3]:
                            page.locator("#hotbar-tab-btn").click(timeout=3000)
                            page.wait_for_timeout(140)
                            chk = page.evaluate(
                                """() => {
                                    const hb = document.getElementById('hotbar');
                                    const joy = document.getElementById('mobile-joystick-zone');
                                    const useBtn = document.getElementById('btn-mobile-use');
                                    const r = (el) => el ? el.getBoundingClientRect() : null;
                                    const overlaps = (a, b) => {
                                        if (!a || !b || a.width <= 0 || b.width <= 0) return false;
                                        return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
                                    };
                                    return {
                                        btns: document.querySelectorAll('#hotbar button').length,
                                        ovJoy: overlaps(r(hb), r(joy)),
                                        ovUse: overlaps(r(hb), r(useBtn)),
                                        label: document.getElementById('hotbar-tab-btn')?.innerText || '',
                                    };
                                }"""
                            )
                            if chk["btns"] != 10 or chk["ovJoy"] or chk["ovUse"]:
                                checks_ok = False
                            if step_tab == 3 and mode_name == "mobile":
                                page.screenshot(path=str(SCREENSHOT_DIR / f"{label}_mobile_hotbar_decor.png"))
                        # Return to farm (0)
                        page.locator("#hotbar-tab-btn").click(timeout=3000)
                        page.wait_for_timeout(120)
                        hotbar_all_tabs_ok = checks_ok
                except Exception:
                    hotbar_tab_switched = False
                    hotbar_all_tabs_ok = False

                quest_info = page.evaluate(
                    """() => {
                        const qt = document.getElementById('hud-quest-tracker');
                        const qb = document.getElementById('hud-quest-body');
                        return {
                            visible: !!qt && !qt.classList.contains('hidden'),
                            label: qt ? (qt.querySelector('.qt-label')?.textContent?.trim() || null) : null,
                            text: qb ? qb.textContent.trim() : null,
                        };
                    }"""
                )

                # Check Miyo standing modal + 4-tab Outpost Hub modal on mobile viewport
                mobile_miyo_modal_ok = None
                mobile_miyo_screenshot = None
                mobile_outpost_modal_ok = None
                mobile_outpost_screenshot = None
                if mode_name == "mobile":
                    try:
                        page.evaluate("() => { const app = window.__GAME__; if (app?.miyo) app.npcModal.open(app.miyo.def); }")
                        page.wait_for_selector("#npc-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(350)
                        mobile_miyo_modal_ok = page.evaluate(
                            """() => {
                                const img = document.getElementById('npc-portrait-img');
                                return Boolean(
                                    img && img.getAttribute('src')?.includes('miyo.webp') &&
                                    document.querySelectorAll('.miyo-mode-card').length === 4 &&
                                    document.querySelectorAll('.miyo-roster-pill').length >= 1 &&
                                    document.getElementById('miyo-parcel-select') &&
                                    document.documentElement.scrollWidth <= window.innerWidth + 2
                                );
                            }"""
                        )
                        m_shot = SCREENSHOT_DIR / f"{label}_mobile_miyo_modal.png"
                        page.screenshot(path=str(m_shot))
                        mobile_miyo_screenshot = str(m_shot.relative_to(PROJECT_ROOT))
                        page.locator("#npc-close-btn").click(timeout=2000)
                        page.wait_for_timeout(160)

                        # Test 4-tab Outpost Unified Hub modal on mobile landscape
                        page.evaluate(
                            """() => {
                                const app = window.__GAME__;
                                if (!app) return;
                                app.parcelSystem.unlockParcel(-1, -1);
                                app.economy.gold = 9999;
                                app.economy.inventory.wood = 99;
                                app.economy.inventory.stone = 99;
                                app.economy.inventory.iron_ore = 99;
                                app.economy.inventory.crystal = 99;
                                app._buildOutpostAtParcel(-1, -1, { name: '북서 구획 (-1,-1)' });
                                const op = app.parcelBuildings.getOutpost(-1, -1);
                                app.npcModal.openOutpostHub(app.miyo.def, op, 'broker');
                            }"""
                        )
                        page.wait_for_selector("#npc-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(300)
                        mobile_outpost_modal_ok = page.evaluate(
                            """() => {
                                const tabs = document.querySelectorAll('#npc-hub-tabs .npc-hub-tab-btn');
                                const pb = document.querySelectorAll('.pb-parcel-card');
                                return Boolean(
                                    tabs.length === 4 &&
                                    pb.length >= 2 &&
                                    document.documentElement.scrollWidth <= window.innerWidth + 2
                                );
                            }"""
                        )
                        mo_shot = SCREENSHOT_DIR / f"{label}_mobile_outpost_modal.png"
                        page.screenshot(path=str(mo_shot))
                        mobile_outpost_screenshot = str(mo_shot.relative_to(PROJECT_ROOT))
                        page.locator("#npc-close-btn").click(timeout=2000)
                        page.evaluate("() => localStorage.removeItem('townlife_save_v1')")
                        page.wait_for_timeout(160)
                    except Exception:
                        mobile_miyo_modal_ok = False
                        mobile_outpost_modal_ok = False

                # Functional checks on desktop: Highland flatten protection + Village Decor 5-slot upgrade + Miyo + Save/Reload persistence
                functional_checks = None
                if mode_name == "desktop":
                    try:
                        fc = page.evaluate(
                            """() => {
                                const app = window.__GAME__;
                                if (!app) return { ok: false, reason: 'no __GAME__' };

                                // 1. Highland parcel flatten target & ore-zone protection check on (0, -1)
                                app.parcelSystem.unlockParcel(0, -1);
                                const targetY = app.terrain.getParcelFlattenTarget(0, -1);
                                const targetY2 = app.terrain.getParcelFlattenTarget(0, -2);
                                const oresInParcel = app.oreManager.nodes.filter(
                                    (n) => n.x >= -100 && n.x <= 100 && n.z >= -300 && n.z <= -100
                                );
                                const oreHeightsBefore = oresInParcel.map((n) => app.terrain.getGroundHeight(n.x, n.z));
                                app._applyParcelClearToggle(0, -1, true, { name: '북쪽 구획 (0,-1)' });
                                const oreHeightsAfter = oresInParcel.map((n) => app.terrain.getGroundHeight(n.x, n.z));
                                let maxOreDelta = 0;
                                for (let i = 0; i < oresInParcel.length; i++) {
                                    maxOreDelta = Math.max(maxOreDelta, Math.abs(oreHeightsAfter[i] - oreHeightsBefore[i]));
                                }
                                app._applyParcelClearToggle(0, -1, false, { name: '북쪽 구획 (0,-1)' });

                                // 2. Village decor upgrade purchase + 3D visibility + passive bonus check
                                app.economy.gold = 10000;
                                const upgradeIds = ['market_awning', 'harvest_gazebo', 'river_lighthouse', 'forge_furnace', 'pioneer_monument'];
                                const bought = [];
                                for (const id of upgradeIds) {
                                    const r = app.economy.buyVillageUpgrade(id);
                                    if (r.ok) bought.push(id);
                                }
                                app.villageDecor.syncOwned(app.economy.villageUpgrades);
                                app._syncDynamicColliders();
                                app._persistState();

                                const visibleCount = [...app.villageDecor.slots.values()].filter((s) => s.group.visible).length;
                                const bonuses = app.economy.getVillageBonuses();

                                // 3. Shipping settlement bonus check (+20% shipping-bin only)
                                app.economy.inventory.wheat = 10;
                                app.economy.depositAllToShippingBin();
                                const shipSummary = app.economy.getShippingSummary();

                                // 4. Tutorial progression + reward + context hint check
                                const goldBeforeTut = app.economy.gold;
                                app._recordTutorialFlag('tilledSoil');
                                const goldAfterTut = app.economy.gold;
                                const tutStateAfter = app.tutorial.getHudState();

                                // Place temporary ripe wheat on tile (0, 0) and verify context hint when holding hoe
                                app.tileGrid.tiles.set('0,0', { floor: 'tilled_soil', obj: 'wheat', stage: 2, watered: false, meta: {} });
                                const tipRipeWheat = app._computeContextHint(
                                    { id: 'hoe' },
                                    { tx: 0, tz: 0, valid: false },
                                    null,
                                    null
                                );
                                app.tileGrid.tiles.delete('0,0');

                                // 5. C4 4-Season Week Calendar & 4 Festivals checks (D2 rebalanced multipliers)
                                // Spring W4 (day 4): pioneer_fair 20% discount
                                app.economy.setCalendarDay(4);
                                const fairSeedPrice = app.economy.getBuyUnitPrice('wheat_seed', 4);
                                const normalSeedPrice = app.economy.getBuyUnitPrice('wheat_seed', 1);
                                const fairParcelPrice = app.economy.getParcelDiscountedPrice(550, 4);
                                const fairDecorPrice = app.economy.getDecorDiscountedCost(750, 4);

                                // Summer W4 (day 8): river_fish_fest 1.65x fish + 2x pier catches
                                app.economy.setCalendarDay(8);
                                const fishFestPrice = app.economy.getSellUnitPrice('river_fish', 8);
                                app.fishing.setSeasonEffects(app.economy.getCalendarEffects(8));
                                const fishFestMaxCatch = app.fishing.getMaxDailyCatches();

                                // Autumn W3 (day 11): frost warning check
                                const autumnW3Phase = app.dayNight.getPhaseInfo();
                                app.dayNight.day = 11;
                                const frostWarnText = app.dayNight.getPhaseInfo().calendar?.frostWarning?.text || null;

                                // Autumn W4 (day 12): grand_harvest 1.65x crop + special quest + festival-night shipping payout
                                app.dayNight.day = 12;
                                app.economy.setCalendarDay(12);
                                const harvestWheatPrice = app.economy.getSellUnitPrice('wheat', 12);
                                const harvestQuests = app.economy.refreshDailyQuests(12, app.seed);
                                const hasSpecialHarvestQuest = harvestQuests.some((q) => q.isSpecialFestival);
                                app.economy.shippingQueue = { wheat: 4 };
                                const festivalSettled = app.economy.settleShippingBinOnSleep(12);

                                // Winter W3 (day 15): deep_freeze crops frozen + ore 1.5x + snow weather
                                app.dayNight.day = 15;
                                app.dayNight.applyVisuals();
                                app.economy.setCalendarDay(15);
                                const freezeOrePrice = app.economy.getSellUnitPrice('iron_ore', 15);
                                const freezeGrowth = app.tileGrid.advanceDay(15);
                                const winterWeatherMode = app.seasonWeather?.mode || null;

                                const savedLegacyDay = 7;

                                // 6. C5 Companion Helper NPC '미요' checks + D2 freeze replant guard
                                const miyoExists = Boolean(app.miyo && app.miyo.group && app.miyo.group.parent);
                                app.economy.gold = Math.max(app.economy.gold, 4000);
                                app.economy.inventory.wheat_seed = 15;
                                const wheatBeforeMiyo = app.economy.inventory.wheat || 0;
                                app.miyo.setMode('assist', app.player.position);
                                const lv2Res = app.miyo.upgradeLevel();
                                const lv3Res = app.miyo.upgradeLevel();
                                app.miyo.setMode('zone', { x: 0, z: 0 });
                                // 6a. On Winter W3 (day 15 Deep Freeze), Miyo Lv.2+ must NOT waste seeds replanting!
                                app.tileGrid.tiles.set('0,0', { floor: 'tilled_soil', obj: 'wheat', stage: 2, watered: false, meta: {} });
                                const seedsBeforeFreeze = app.economy.inventory.wheat_seed;
                                app.miyo.performWorkAction(
                                    { kind: 'crop', tx: 0, tz: 0, x: 1.25, z: 1.25 },
                                    app.player.position
                                );
                                const seedsAfterFreeze = app.economy.inventory.wheat_seed;
                                const freezeTile = app.tileGrid.getTile(0, 0);
                                const miyoFreezeReplantBlocked = seedsAfterFreeze === seedsBeforeFreeze && (!freezeTile || !freezeTile.obj);
                                // 6b. On Spring W1 (day 1), Miyo Lv.2+ auto-harvests + auto-replants + spawns 3D drops!
                                app.dayNight.day = 1;
                                app.economy.setCalendarDay(1);
                                app.tileGrid.tiles.set('0,0', { floor: 'tilled_soil', obj: 'wheat', stage: 2, watered: false, meta: {} });
                                const dropsBefore = app.harvestDrops.activeCount;
                                const miyoActed = app.miyo.performWorkAction(
                                    { kind: 'crop', tx: 0, tz: 0, x: 1.25, z: 1.25 },
                                    app.player.position
                                );
                                const dropsAfter = app.harvestDrops.activeCount;
                                const wheatAfterMiyo = app.economy.inventory.wheat || 0;
                                const replantedTile = app.tileGrid.getTile(0, 0);
                                const miyoReplanted = Boolean(replantedTile && replantedTile.obj === 'wheat' && replantedTile.stage === 0);
                                app.tileGrid.tiles.delete('0,0');
                                // Keep winter scene off for normal shot, restore day 1 visual
                                app.dayNight.applyVisuals();

                                // 7. D1 (v0.14) safety & UX checks: shipping bin no stone_path dupe,
                                //    area scythe zero-demolition, hoe on paved tile blocked,
                                //    barehand mode, pointer-lock banner hidden, Miyo bangs clearance & F priority!
                                const d1Inv = { shipping_bin: 1, stone_path: 0, fence: 0, street_lamp: 0, warp_obelisk: 0, fish_trap: 0, wheat: 0 };
                                // 7a. Shipping bin placed on bare grass must NOT create stone_path; removing deletes tile cleanly
                                const binTestTile = [2, 2];
                                const binTestKey = '2,2';
                                app.tileGrid.tiles.delete(binTestKey);
                                app.tileGrid.applyAction([binTestTile], 'shipping_bin', d1Inv);
                                const binAfterPlace = app.tileGrid.getTile(2, 2);
                                const binPlacedNoStonePath = Boolean(binAfterPlace && binAfterPlace.obj === 'shipping_bin' && binAfterPlace.floor === null);
                                app.tileGrid.applyAction([binTestTile], 'scythe', d1Inv);
                                const binAfterRemove = app.tileGrid.getTile(2, 2);
                                const binRemovedClean = !binAfterRemove && d1Inv.stone_path === 0 && d1Inv.shipping_bin === 1;

                                // 7b. Starter shipping bin removal yields zero free stone_path
                                const starterBinKey = '-5,-2';
                                const starterBinBefore = app.tileGrid.tiles.get(starterBinKey);
                                let starterBinNoFreePath = true;
                                if (starterBinBefore && starterBinBefore.obj === 'shipping_bin') {
                                    starterBinNoFreePath = starterBinBefore.floor !== 'stone_path';
                                }

                                // 7c. Hoe on stone_path & wooden_pier must NOT overwrite/vaporize them
                                app.tileGrid.tiles.set('3,2', { floor: 'stone_path', obj: null, stage: 0, watered: false, meta: null });
                                app.tileGrid.tiles.set('4,2', { floor: 'wooden_pier', obj: null, stage: 0, watered: false, meta: null });
                                const hoeOnPathEval = app.tileGrid.evaluateTileAction(3, 2, 'hoe', d1Inv);
                                const hoeOnPierEval = app.tileGrid.evaluateTileAction(4, 2, 'hoe', d1Inv);
                                app.tileGrid.applyAction([[3, 2], [4, 2]], 'hoe', d1Inv);
                                const pathSurvivedHoe = app.tileGrid.getTile(3, 2)?.floor === 'stone_path';
                                const pierSurvivedHoe = app.tileGrid.getTile(4, 2)?.floor === 'wooden_pier';

                                // 7d. Area scythe (Lv.3 / 9 targets) must NEVER demolish non-ripe structures/floors/immature crops!
                                const areaTargets = [
                                    [3, 2], [4, 2], [5, 2],
                                    [3, 3], [4, 3], [5, 3],
                                    [3, 4], [4, 4], [5, 4],
                                ];
                                app.tileGrid.tiles.set('5,2', { floor: null, obj: 'fence', stage: 0, watered: false, meta: null });
                                app.tileGrid.tiles.set('3,3', { floor: null, obj: 'street_lamp', stage: 0, watered: false, meta: null });
                                app.tileGrid.tiles.set('4,3', { floor: null, obj: 'shipping_bin', stage: 0, watered: false, meta: null });
                                app.tileGrid.tiles.set('5,3', { floor: null, obj: 'warp_obelisk', stage: 0, watered: false, meta: { name: 'T' } });
                                app.tileGrid.tiles.set('3,4', { floor: 'wooden_pier', obj: 'fish_trap', stage: 0, watered: false, meta: null });
                                app.tileGrid.tiles.set('4,4', { floor: 'tilled_soil', obj: 'wheat', stage: 0, watered: false, meta: null });
                                app.tileGrid.tiles.set('5,4', { floor: 'tilled_soil', obj: null, stage: 0, watered: false, meta: null });

                                const noRipeScytheTargets = app.tileGrid.getTargetTiles({ x: 11.25, z: 8.75 }, 0, 'scythe', 3, d1Inv, { tx: 4, tz: 3 });
                                const areaScytheNoRipeRes = app.tileGrid.applyAction(areaTargets, 'scythe', d1Inv);
                                const allProtectedWhenNoRipe =
                                    areaScytheNoRipeRes.actedCount === 0 &&
                                    app.tileGrid.getTile(3, 2)?.floor === 'stone_path' &&
                                    app.tileGrid.getTile(5, 2)?.obj === 'fence' &&
                                    app.tileGrid.getTile(3, 3)?.obj === 'street_lamp' &&
                                    app.tileGrid.getTile(4, 3)?.obj === 'shipping_bin' &&
                                    app.tileGrid.getTile(5, 3)?.obj === 'warp_obelisk' &&
                                    app.tileGrid.getTile(3, 4)?.obj === 'fish_trap' &&
                                    app.tileGrid.getTile(4, 4)?.obj === 'wheat' &&
                                    app.tileGrid.getTile(5, 4)?.floor === 'tilled_soil';

                                // Mix 1 ripe wheat into the 9 targets: ONLY that 1 ripe wheat may be harvested!
                                app.tileGrid.tiles.set('5,4', { floor: 'tilled_soil', obj: 'wheat', stage: 2, watered: false, meta: null });
                                const areaScytheMixedRes = app.tileGrid.applyAction(areaTargets, 'scythe', d1Inv);
                                const mixedOnlyHarvestedRipe =
                                    areaScytheMixedRes.actedCount === 1 &&
                                    areaScytheMixedRes.harvestedWheat >= 2 &&
                                    app.tileGrid.getTile(5, 4)?.obj === null &&
                                    app.tileGrid.getTile(3, 2)?.floor === 'stone_path' &&
                                    app.tileGrid.getTile(5, 2)?.obj === 'fence' &&
                                    app.tileGrid.getTile(3, 3)?.obj === 'street_lamp' &&
                                    app.tileGrid.getTile(4, 3)?.obj === 'shipping_bin' &&
                                    app.tileGrid.getTile(5, 3)?.obj === 'warp_obelisk' &&
                                    app.tileGrid.getTile(3, 4)?.obj === 'fish_trap' &&
                                    app.tileGrid.getTile(4, 4)?.obj === 'wheat';

                                // Clean up test tiles
                                for (const [tx, tz] of areaTargets) app.tileGrid.tiles.delete(`${tx},${tz}`);
                                app.tileGrid.rebuildVisuals();

                                // 7e. Barehand mode hides all tool models & cursor cells
                                app._selectSlot(-1, false);
                                const barehandActive = app.activeSlotIdx === -1;
                                const barehandToolsHidden = Object.values(app.player.toolModels).every((m) => !m.visible);
                                const barehandBtnVisible = Boolean(document.getElementById('hotbar-barehand-btn'));
                                app.tileGrid.updateCursor(app.player.position, app.player.yaw, 'hoe', 1, app.economy.inventory, false, null);
                                const barehandCursorHidden = app.tileGrid.cursorCells.every((c) => !c.group.visible);
                                app._selectSlot(0, false);

                                // 7f. PC pointer-lock banner stays hidden
                                const pointerBannerHidden = Boolean(
                                    document.getElementById('pointer-lock-banner')?.classList.contains('hidden')
                                );

                                // 7g. Miyo bangs clear of hairCap/head (no z-fighting overlap) + F priority beats Miyo!
                                const miyoBangsZ = app.miyo?._bangs?.position?.z || 0;
                                const miyoHairCapZ = app.miyo?._hairCap?.position?.z || 0;
                                const miyoBangsClear = miyoBangsZ - miyoHairCapZ >= 0.24;

                                const savedPlayerPos = { x: app.player.position.x, z: app.player.position.z };
                                const savedMiyoPos = { x: app.miyo.position.x, z: app.miyo.position.z };
                                app.player.teleportTo(app.macro.bedSpot.x, app.macro.bedSpot.z);
                                app.miyo.teleportTo(app.macro.bedSpot.x, app.macro.bedSpot.z);
                                const bedBeatsMiyo = app._getNearestInteractable()?.kind === 'bed';
                                app.player.teleportTo(app.npcManager.npcs[0].position.x, app.npcManager.npcs[0].position.z);
                                app.miyo.teleportTo(app.npcManager.npcs[0].position.x, app.npcManager.npcs[0].position.z);
                                const npcBeatsMiyo = app._getNearestInteractable()?.kind === 'npc';
                                app.player.teleportTo(savedPlayerPos.x, savedPlayerPos.z);
                                app.miyo.teleportTo(savedMiyoPos.x, savedMiyoPos.z);

                                // 8. D2 (v0.15) Economy rebalance, 4-tier VIP curve, 0.5x Miyo weight,
                                //    4-week Spring income simulation & legacy save compatibility
                                const econSim = new app.economy.constructor();
                                const startGoldIs150 = econSim.gold === 150;
                                const toolLv2Cost = econSim.getNextToolUpgrade()?.cost || 0;
                                econSim.toolLevel = 2;
                                const toolLv3Cost = econSim.getNextToolUpgrade()?.cost || 0;
                                econSim.toolLevel = 1;

                                // 4-week active Y1 Spring simulation
                                const simWeeks = [
                                    { wheat: 6, pumpkin: 1, apple: 3, stone: 9, river_fish: 2 },
                                    { wheat: 12, pumpkin: 1, apple: 3, stone: 3, iron_ore: 1, river_fish: 2 },
                                    { wheat: 12, pumpkin: 2, apple: 3, stone: 3, iron_ore: 2, river_fish: 2, silver_trout: 1 },
                                    { wheat: 12, pumpkin: 2, apple: 3, stone: 2, iron_ore: 1, river_fish: 2 },
                                ];
                                for (let w = 0; w < simWeeks.length; w++) {
                                    econSim.setCalendarDay(w + 1);
                                    econSim.refreshDailyFeatured(w + 1, app.seed);
                                    for (const [itemId, qty] of Object.entries(simWeeks[w])) {
                                        econSim.addItem(itemId, qty);
                                        econSim.sellItem(itemId, qty, w + 1);
                                    }
                                }
                                // Include typical 7-step tutorial payout (130G)
                                econSim.stats.totalEarned += 130;
                                const spring4WeekIncome = econSim.stats.totalEarned;
                                const spring4WeekInBand = spring4WeekIncome >= 900 && spring4WeekIncome <= 1600;
                                const spring4WeekRank = econSim.getTradeTier().rank;

                                // 0.5x Miyo score weight unit test
                                const scoreEco = new app.economy.constructor();
                                scoreEco.stats.totalHarvests = 10;
                                const playerHarvestScore = scoreEco.getTradeScore(); // 120
                                scoreEco.stats.totalHarvests = 0;
                                scoreEco.stats.miyoHarvests = 10;
                                const miyoHarvestScore = scoreEco.getTradeScore(); // 60
                                const miyoHalfWeightOk = playerHarvestScore === 120 && miyoHarvestScore === 60;

                                // 4-tier thresholds (Lv.2=2,800, Lv.3=27,000, Lv.4 VIP=120,000)
                                const tierEco = new app.economy.constructor();
                                tierEco.stats.totalEarned = 0; const r1 = tierEco.getTradeTier().rank;
                                tierEco.stats.totalEarned = 2800; const r2 = tierEco.getTradeTier().rank;
                                tierEco.stats.totalEarned = 9000; const r2Still = tierEco.getTradeTier().rank;
                                tierEco.stats.totalEarned = 27000; const r3 = tierEco.getTradeTier().rank;
                                tierEco.stats.totalEarned = 120000; const r4 = tierEco.getTradeTier().rank;
                                const fourTiersOk = r1 === 1 && r2 === 2 && r2Still === 2 && r3 === 3 && r4 === 4;

                                // Parcel pricing curve sanity (base ring1 550~750, diag 1100, ring2 1800~3200, corner 4200)
                                // + E2 (v0.20) owned-count escalation verification
                                const ownedNow = app.parcelSystem.getOwnedCount();
                                const adjParcels = app.parcelSystem.getAdjacentPurchasableParcels();
                                const adjParcelsOk = adjParcels.length > 0 && adjParcels.every((p) => {
                                    const bp = p.basePrice ?? p.price;
                                    const expectedEsc = Math.round((bp * (1 + (ownedNow - 1) * 0.14)) / 10) * 10;
                                    const escMatch = p.price === expectedEsc;
                                    const ring = Math.max(Math.abs(p.px), Math.abs(p.pz));
                                    const dist = Math.abs(p.px) + Math.abs(p.pz);
                                    let baseOk = false;
                                    if (ring === 1 && dist === 1) baseOk = bp >= 550 && bp <= 750;
                                    else if (ring === 1 && dist === 2) baseOk = bp === 1100;
                                    else if (Math.abs(p.px) === 2 && Math.abs(p.pz) === 2) baseOk = bp === 4200;
                                    else baseOk = bp >= 1800 && bp <= 3200;
                                    return baseOk && escMatch;
                                });
                                const pEsc = (base, cnt) => app.parcelSystem.getEscalatedParcelPrice(base, cnt);
                                const parcelEscalationOk = (
                                    pEsc(1000, 1) === 1000 &&
                                    pEsc(1000, 2) === 1140 &&
                                    pEsc(1000, 4) === 1420 &&
                                    pEsc(1000, 10) === 2260 &&
                                    pEsc(1000, 20) === 3660 &&
                                    app.economy.getParcelDiscountedPrice(1000, 1, 2) === 1140 &&
                                    app.economy.getParcelDiscountedPrice(1000, 4, 2) === 910
                                );

                                // Legacy save compat: miyo block without `joined` defaults joined === true
                                const legacyMiyoWasJoined = app.miyo.joined;
                                app.miyo.loadState({ level: 1, mode: 'assist' });
                                const legacyMiyoJoinedOk = app.miyo.joined === true;
                                app.miyo.level = 3;
                                app.miyo.mode = 'zone';
                                app.miyo.joined = legacyMiyoWasJoined;

                                // 9. D3 (v0.16) Biome-terrain match + Axe chopping + Wood crafting + Forest rebuild project
                                const pondParcels = [];
                                const forestReserveParcels = [];
                                for (let px = -2; px <= 2; px++) {
                                    for (let pz = -2; pz <= 2; pz++) {
                                        const bm = app.parcelSystem.getBiomeBonusAt(px * 200, pz * 200);
                                        if (bm.id === 'pond_forest') {
                                            let waterCells = 0;
                                            let totalCells = 0;
                                            let maxBankSlope = 0;
                                            for (let lx = -85; lx <= 85; lx += 10) {
                                                for (let lz = -85; lz <= 85; lz += 10) {
                                                    const wx = px * 200 + lx;
                                                    const wz = pz * 200 + lz;
                                                    const wi = app.terrain.getWaterInfo(wx, wz);
                                                    totalCells++;
                                                    if (wi.submerged) waterCells++;
                                                    else if (wi.shoreWeight > 0.25) {
                                                        const sl = app.terrain.getSlopeDeg(wx, wz);
                                                        if (sl > maxBankSlope) maxBankSlope = sl;
                                                    }
                                                }
                                            }
                                            pondParcels.push({
                                                key: `${px},${pz}`,
                                                waterRatio: Number((waterCells / Math.max(1, totalCells)).toFixed(3)),
                                                maxBankSlope: Number(maxBankSlope.toFixed(1)),
                                            });
                                        } else if (bm.id === 'forest_reserve') {
                                            forestReserveParcels.push(`${px},${pz}`);
                                        }
                                    }
                                }
                                const allPondParcelsHaveWater = pondParcels.length === 6 && pondParcels.every((p) => p.waterRatio >= 0.04);
                                const allPondBanksGentle = pondParcels.every((p) => p.maxBankSlope <= 12);
                                const forestReserveCountOk = forestReserveParcels.length >= 3 && forestReserveParcels.length <= 5;
                                // E1 (v0.19) Watershed checks: zero circular ponds, 6 branching rivers, dry hub/quarry/ores
                                const noCopyPastePonds = (app.macro.ponds || []).length === 0;
                                const branchingRiversOk = (app.macro.rivers || []).length >= 6;
                                const drySites = [
                                    [-18, -28], [-18, -13], [-33, -26], [-3.5, -26], [-18, -45],
                                    [-18, -7.8], [-16, -2.5], [-10, 22], [-73, 19], [-74, 46], [-54, 63], [-80, 0],
                                ];
                                const hubQuarryDryOk = drySites.every(([sx, sz]) => {
                                    const wi = app.terrain.getWaterInfo(sx, sz);
                                    return !wi.submerged && wi.groundY >= 1.0;
                                });
                                const outerOresDryOk = (app.macro.oreNodes || []).every((ore) => !app.terrain.getWaterInfo(ore.x, ore.z).submerged);

                                // 9b. Test forest_reserve (-1, -1) unlock, dense tree generation, axe chop -> wood gain -> delta mask
                                app.parcelSystem.unlockParcel(-1, -1);
                                app.regionManager.updateStreaming(-200, -200, true);
                                const reserveTrees = app.regionManager.getActiveTreesNear({ x: -200, z: -200 }, 80)
                                    .filter((t) => t.px === -1 && t.pz === -1);
                                const reserveHasDenseTrees = reserveTrees.length >= 25;
                                const chopTarget = reserveTrees[0];
                                const woodBeforeChop = app.economy.inventory.wood || 0;
                                let chopResult = null;
                                if (chopTarget) {
                                    // Chop until felled (max 4 swings)
                                    for (let s = 0; s < 4; s++) {
                                        chopResult = app.regionManager.biomePcg.chopTree(chopTarget, app.economy.toolLevel, app.parcelSystem);
                                        if (chopResult.felled) {
                                            app.economy.addItem('wood', chopResult.woodCount);
                                            app.economy.stats.totalChopped = (app.economy.stats.totalChopped || 0) + 1;
                                            break;
                                        }
                                    }
                                }
                                const woodAfterChop = app.economy.inventory.wood || 0;
                                const choppedKeySaved = Boolean(chopTarget && app.regionManager.biomePcg.choppedTrees.has(chopTarget.key));
                                const choppedInReserveBeforeRebuild = app.regionManager.biomePcg.countChoppedInParcel(-1, -1, app.macro);

                                // 9c. Test wood-based crafting (wooden_pier: 4 wood + 15G -> +5 piers)
                                app.economy.inventory.wood = Math.max(app.economy.inventory.wood, 10);
                                app.economy.gold = Math.max(app.economy.gold, 500);
                                const piersBeforeCraft = app.economy.inventory.wooden_pier || 0;
                                const woodBeforeCraft = app.economy.inventory.wood;
                                const goldBeforeCraft = app.economy.gold;
                                const craftRes = app.economy.craftItemWithWood('wooden_pier');
                                const woodCraftOk = Boolean(
                                    craftRes.ok &&
                                    app.economy.inventory.wooden_pier === piersBeforeCraft + 5 &&
                                    app.economy.inventory.wood === woodBeforeCraft - 4 &&
                                    app.economy.gold === goldBeforeCraft - 15
                                );

                                // 9d. Test 숲 재건 프로젝트 on forest_reserve (-1, -1): 120G, 1 week -> completes in 1 sleep with regrownBoost!
                                const rebuildStartRes = app._startForestRebuildProject(-1, -1, { name: '북서쪽 구획 (-1,-1)' });
                                const choppedAfterStart = app.regionManager.biomePcg.countChoppedInParcel(-1, -1, app.macro);
                                const rebuildAdvance = app.parcelSystem.advanceForestProjects();
                                const projAfterAdvance = app.parcelSystem.getForestProject(-1, -1);
                                const forestRebuildOk = Boolean(
                                    rebuildStartRes.ok &&
                                    rebuildStartRes.spec.weeks === 1 &&
                                    rebuildStartRes.spec.cost === 120 &&
                                    choppedAfterStart === 0 &&
                                    rebuildAdvance.completed.length === 1 &&
                                    projAfterAdvance?.stage === 2 &&
                                    projAfterAdvance?.regrownBoost === true
                                );

                                // Re-chop a test tree to verify choppedTrees persistence across reload!
                                const persistChopTarget = reserveTrees[1] || reserveTrees[0];
                                if (persistChopTarget) {
                                    app.regionManager.biomePcg.choppedTrees.add(persistChopTarget.key);
                                }

                                // 10. D4 Multi-Miyo Clone System (미요 A~Z), Migration, Parcel Assignment, Far Culling & Sleep Settlement
                                const legacyPayload = {
                                    level: 2,
                                    mode: 'zone',
                                    joined: true,
                                    anchor: { x: -18, z: -14 },
                                    pos: { x: -17, z: -13 },
                                    stats: { harvested: 7, trapped: 2, replanted: 3, mined: 0, shipped: 4 },
                                };
                                app.miyoManager.loadState(null, legacyPayload, { x: 0, z: 0 });
                                const migratedA = app.miyoManager.getPrimary();
                                const legacyMigrationOk = Boolean(
                                    migratedA &&
                                    migratedA.id === 'A' &&
                                    migratedA.level === 2 &&
                                    migratedA.mode === 'zone' &&
                                    migratedA.assignedParcel === '0,0' &&
                                    migratedA.stats.harvested === 7 &&
                                    migratedA.stats.trapped === 2
                                );
                                // Restore primary Miyo A to Lv.3 zone state for prior assertions + recruit B and C
                                migratedA.level = 3;
                                migratedA.mode = 'zone';
                                migratedA.assignedParcel = '0,0';
                                app.miyo = migratedA;

                                app.economy.gold = 5000;
                                app.economy.inventory.wood = 60;
                                const recruitB = app.miyoManager.recruitClone(app.player.position, app.player.yaw);
                                const afterBGold = app.economy.gold;
                                const afterBWood = app.economy.inventory.wood;
                                const recruitC = app.miyoManager.recruitClone(app.player.position, app.player.yaw);
                                const afterCGold = app.economy.gold;
                                const afterCWood = app.economy.inventory.wood;
                                const recruitCostsOk = Boolean(
                                    recruitB.ok &&
                                    recruitC.ok &&
                                    afterBGold === 4100 &&
                                    afterBWood === 45 &&
                                    afterCGold === 2600 &&
                                    afterCWood === 20 &&
                                    app.miyoManager.getCount() === 3
                                );
                                const distinctAccentsOk = Boolean(
                                    recruitB.clone &&
                                    recruitC.clone &&
                                    migratedA.accent.badge !== recruitB.clone.accent.badge &&
                                    recruitB.clone.accent.badge !== recruitC.clone.accent.badge &&
                                    migratedA.group.name === 'helper_miyo_A' &&
                                    recruitB.clone.group.name === 'helper_miyo_B' &&
                                    recruitC.clone.group.name === 'helper_miyo_C'
                                );

                                // Assign Miyo B to forest_reserve (-1, -1), upgrade to Lv.3, test far culling + nameplate auto-hide
                                app.parcelSystem.unlockParcel(-1, -1);
                                const assignB = recruitB.clone.assignToParcel(-1, -1, 'zone', true);
                                recruitB.clone.level = 3;
                                recruitB.clone.update(0.016, 1.0, { x: -12, z: -19 }, 0, false, 0);
                                const farCulledOk = Boolean(recruitB.clone.isFarCulled && recruitB.clone.group.visible === false);
                                // Check nameplate auto-hide at ~60u (visible 3D body, hidden nameplate)
                                recruitB.clone.teleportTo(-12 + 60, -19);
                                recruitB.clone.update(0.016, 1.0, { x: -12, z: -19 }, 0, false, 0);
                                const nameplateHiddenFarOk = Boolean(recruitB.clone.label && recruitB.clone.label.visible === false);
                                // Restore B inside (-1, -1) for sleep settlement & persistence check
                                recruitB.clone.assignToParcel(-1, -1, 'zone', true);
                                const woodBeforeSleepMiyo = app.economy.inventory.wood;
                                const sleepReports = app.miyoManager.settleOffchunkOnSleep(5, false);
                                const woodAfterSleepMiyo = app.economy.inventory.wood;
                                const offchunkSleepOk = Boolean(
                                    assignB.ok &&
                                    sleepReports.some((r) => r.id === 'B' && r.chopped > 0) &&
                                    woodAfterSleepMiyo > woodBeforeSleepMiyo
                                );
                                const mapMarkersCount = app.miyoManager.getMapMarkers().length;
                                app.miyoManager.setSelectedId('B');

                                // ── D5 (v0.18): Outpost Hub + Staff Miyo 4-Tab Modal + Parcel Buildings 3종 + Monument Global Cap ──
                                app.economy.gold = 25000;
                                app.economy.inventory.wood = 200;
                                app.economy.inventory.stone = 200;
                                app.economy.inventory.iron_ore = 100;
                                app.economy.inventory.crystal = 50;

                                const opHubBlockedOnCenter = !app._buildOutpostAtParcel(0, 0, { name: '거점' }).ok;
                                const opBuiltRes = app._buildOutpostAtParcel(-1, -1, { name: '북서 구획 (-1,-1)' });
                                const opBuilt = Boolean(opBuiltRes?.ok && app.parcelBuildings.hasOutpost(-1, -1));
                                const builtOutpost = app.parcelBuildings.getOutpost(-1, -1);

                                // Build all 3 specialized buildings on (-1, -1)
                                const bBarnRes = app._buildParcelBuildingAtParcel(-1, -1, 'parcel_barn', { name: '북서' });
                                const bMillRes = app._buildParcelBuildingAtParcel(-1, -1, 'parcel_mill', { name: '북서' });
                                const bMonRes = app._buildParcelBuildingAtParcel(-1, -1, 'parcel_monument', { name: '북서' });
                                const all3Built = Boolean(bBarnRes?.ok && bMillRes?.ok && bMonRes?.ok);

                                const pbHere = app.parcelBuildings.getParcelBonuses(-1, -1);
                                const pbCenter = app.parcelBuildings.getParcelBonuses(0, 0);
                                const localOnlyOk = (
                                    Math.abs(pbHere.cropYieldBonus - 0.25) < 0.001 &&
                                    Math.abs(pbHere.shippingBonus - 0.1) < 0.001 &&
                                    pbHere.woodBonus === 1 &&
                                    Math.abs(pbHere.mineBonusChance - 0.25) < 0.001 &&
                                    Math.abs(pbHere.miyoSpeedMult - 1.3) < 0.001 &&
                                    pbCenter.cropYieldBonus === 0 &&
                                    pbCenter.woodBonus === 0 &&
                                    pbCenter.mineBonusChance === 0 &&
                                    pbCenter.miyoSpeedMult === 1.0
                                );

                                // Test global monument bonus (+2% per monument, capped at +20%)
                                const mon1 = app.parcelBuildings.getGlobalMonumentBonus();
                                const savedMapSnap = app.parcelBuildings.serialize();
                                const fakeCapState = {};
                                for (let fi = 0; fi < 12; fi++) {
                                    const fx = (fi % 5) - 2;
                                    const fz = Math.floor(fi / 5) - 2;
                                    fakeCapState[`${fx},${fz}`] = { outpost: null, buildings: ['parcel_monument'] };
                                }
                                app.parcelBuildings.loadState(fakeCapState);
                                const monCap = app.parcelBuildings.getGlobalMonumentBonus();
                                app.parcelBuildings.loadState(savedMapSnap);
                                const monumentCapOk = (
                                    mon1.count === 1 && Math.abs(mon1.pct - 0.02) < 0.001 &&
                                    monCap.count === 12 && Math.abs(monCap.pct - 0.2) < 0.001
                                );

                                // Assign Miyo C as outpost staff & verify bed + staff F interaction
                                const staffRes = app._assignMiyoAsOutpostStaff('C', -1, -1);
                                const miyoC = app.miyoManager.getById('C');
                                const staffAssignedOk = Boolean(
                                    staffRes?.ok &&
                                    miyoC?.mode === 'staff' &&
                                    app.parcelBuildings.getOutpost(-1, -1)?.staffMiyoId === 'C'
                                );
                                app.player.teleportTo(builtOutpost.bedX, builtOutpost.bedZ + 0.8);
                                const opBedInter = app._getNearestInteractable();
                                const opBedOk = Boolean(opBedInter?.kind === 'bed' && opBedInter?.target?.outpost?.key === '-1,-1');

                                app.player.teleportTo(builtOutpost.staffX, builtOutpost.staffZ + 1.0);
                                const opStaffInter = app._getNearestInteractable();
                                const opStaffInteractOk = Boolean(
                                    opStaffInter?.kind === 'miyo' &&
                                    opStaffInter?.outpost?.key === '-1,-1'
                                );

                                // Test shipping settlement includes barn (+10%) + village (+20%) + monument (+2%)
                                app.economy.shippingQueue = {};
                                app.economy.shippingBarnBonusByItem = {};
                                app.economy.inventory.wheat = 10;
                                app.economy.depositAllToShippingBin(0.1);
                                const settledD5 = app.economy.settleShippingBinOnSleep(app.dayNight.day);
                                const shipBonusesAppliedOk = Boolean(
                                    settledD5.barnBonusGold > 0 &&
                                    settledD5.villageBonusGold > 0 &&
                                    settledD5.monumentBonusGold > 0
                                );

                                app.regionManager.updateStreaming(-12, -19, true);

                                app._persistState();
                                const rawSave = JSON.parse(localStorage.getItem('townlife_save_v1') || '{}');
                                rawSave.dayNight = { day: savedLegacyDay, timeOfDay: 0.35 };
                                localStorage.setItem('townlife_save_v1', JSON.stringify(rawSave));

                                // ── E2 (v0.20): Escalating Cost Tiers (Parcel, Outpost, Buildings, Miyo B~Z) + v0.18 Cleanup ──
                                const opCost1 = app.parcelBuildings.getOutpostCost(0);
                                const opCost2 = app.parcelBuildings.getOutpostCost(1);
                                const opCost3 = app.parcelBuildings.getOutpostCost(2);
                                const opCost4 = app.parcelBuildings.getOutpostCost(3);
                                const outpostEscalationOk = (
                                    opCost1.order === 1 && opCost1.cost.gold === 1200 && opCost1.cost.wood === 24 && opCost1.cost.stone === 16 && opCost1.cost.iron_ore === 6 &&
                                    opCost2.order === 2 && opCost2.cost.gold === 1740 && opCost2.cost.wood === 30 && opCost2.cost.stone === 20 && opCost2.cost.iron_ore === 8 &&
                                    opCost3.order === 3 && opCost3.cost.gold === 2280 && opCost3.cost.wood === 36 && opCost3.cost.stone === 24 && opCost3.cost.iron_ore === 9 &&
                                    opCost4.order === 4 && opCost4.cost.gold === 2820 && opCost4.cost.wood === 42 && opCost4.cost.stone === 28 && opCost4.cost.iron_ore === 11
                                );
                                const barn1 = app.parcelBuildings.getParcelBuildingCost('parcel_barn', 0);
                                const barn2 = app.parcelBuildings.getParcelBuildingCost('parcel_barn', 1);
                                const barn3 = app.parcelBuildings.getParcelBuildingCost('parcel_barn', 2);
                                const mill2 = app.parcelBuildings.getParcelBuildingCost('parcel_mill', 1);
                                const mon2 = app.parcelBuildings.getParcelBuildingCost('parcel_monument', 1);
                                const parcelBuildingEscalationOk = (
                                    barn1.cost.gold === 650 && barn1.cost.wood === 14 && barn1.cost.stone === 10 &&
                                    barn2.cost.gold === 880 && barn2.cost.wood === 17 && barn2.cost.stone === 12 &&
                                    barn3.cost.gold === 1110 && barn3.cost.wood === 20 && barn3.cost.stone === 14 &&
                                    mill2.cost.gold === 1050 && mon2.cost.gold === 1490
                                );
                                // Actual charge check: outpost & barn built above were 1st, next quotes must be 2nd!
                                const liveOpOrder = app.parcelBuildings.getOutpostCost().order;
                                const liveBarnOrder = app.parcelBuildings.getParcelBuildingCost('parcel_barn').order;
                                const liveOrdersOk = liveOpOrder === 2 && liveBarnOrder === 2;

                                // Miyo A/B/C/D upgrade costs (A unchanged: 850/2400; B~Z: round50(base*(1+idx*0.30)))
                                const mA = app.miyoManager.getById('A');
                                const mB = app.miyoManager.getById('B');
                                const mC = app.miyoManager.getById('C');
                                const origALv = mA.level; const origBLv = mB.level; const origCLv = mC.level;
                                mA.level = 1; const aLv2 = mA.getNextUpgrade()?.cost; mA.level = 2; const aLv3 = mA.getNextUpgrade()?.cost;
                                mB.level = 1; const bLv2 = mB.getNextUpgrade()?.cost; mB.level = 2; const bLv3 = mB.getNextUpgrade()?.cost;
                                mC.level = 1; const cLv2 = mC.getNextUpgrade()?.cost; mC.level = 2; const cLv3 = mC.getNextUpgrade()?.cost;
                                // Verify real deduction on Miyo B Lv.2 charges 1100G (not 850G)
                                mB.level = 1;
                                const goldBeforeMB = app.economy.gold;
                                const mbUpRes = mB.upgradeLevel();
                                const mbCharged = goldBeforeMB - app.economy.gold;
                                mA.level = origALv; mB.level = origBLv; mC.level = origCLv;
                                const miyoUpgradeEscalationOk = (
                                    aLv2 === 850 && aLv3 === 2400 &&
                                    bLv2 === 1100 && bLv3 === 3100 &&
                                    cLv2 === 1350 && cLv3 === 3850 &&
                                    Boolean(mbUpRes?.ok) && mbCharged === 1100
                                );

                                // Test shipping bin F prompt shows '창고 +10%' inside (-1,-1) parcel with parcel_barn
                                const tmpBinKey = '-80,-80'; // world (-198.75, -198.75) inside (-1,-1)
                                const hadTmpBin = app.tileGrid.tiles.has(tmpBinKey);
                                const prevTmpBin = app.tileGrid.tiles.get(tmpBinKey);
                                app.tileGrid.tiles.set(tmpBinKey, { floor: null, obj: 'shipping_bin', stage: 0, watered: false, meta: null });
                                app.player.teleportTo(-198.75, -198.75);
                                const barnBinInter = app._getNearestInteractable();
                                const barnShippingPromptOk = Boolean(
                                    barnBinInter?.kind === 'shipping_bin' &&
                                    (barnBinInter.prompt || '').includes('창고 +10%')
                                );
                                if (hadTmpBin) app.tileGrid.tiles.set(tmpBinKey, prevTmpBin);
                                else app.tileGrid.tiles.delete(tmpBinKey);

                                // Verify village decor 5 base prices frozen (750~3200G)
                                const decorPricesFrozenOk = (
                                    app.economy.getDecorDiscountedCost(750, 1) === 750 &&
                                    app.economy.getDecorDiscountedCost(1050, 1) === 1050 &&
                                    app.economy.getDecorDiscountedCost(1450, 1) === 1450 &&
                                    app.economy.getDecorDiscountedCost(2100, 1) === 2100 &&
                                    app.economy.getDecorDiscountedCost(3200, 1) === 3200
                                );

                                // Move camera/player slightly back to inspect hub decor
                                app.player.teleportTo(-12, -19);
                                app.npcModal.open({
                                    id: 'npc_sera',
                                    name: '세라',
                                    role: '토지 브로커',
                                    shopType: 'broker',
                                    portrait: './assets/char/sera.webp',
                                    accentColor: '#b59ce6',
                                    greetings: ['테스트'],
                                });

                                return {
                                    ok: true,
                                    highlandParcel0m1TargetY: targetY,
                                    highlandParcel0m2TargetY: targetY2,
                                    highlandOreCount: oresInParcel.length,
                                    highlandOreMaxDelta: Number(maxOreDelta.toFixed(4)),
                                    highlandOreProtected: maxOreDelta < 0.05,
                                    decorBoughtCount: bought.length,
                                    decorVisibleCount: visibleCount,
                                    shippingBonusPct: bonuses.shippingBonusPct,
                                    cropBonusChance: bonuses.cropBonusChance,
                                    troutBonusChance: bonuses.troutBonusChance,
                                    mineBonusChance: bonuses.mineBonusChance,
                                    shippingBonusGoldPreview: shipSummary.villageBonusGold,
                                    tutorialStep1Reward: goldAfterTut - goldBeforeTut,
                                    tutorialNextStep: tutStateAfter?.step?.id || null,
                                    contextTipRipeWheat: tipRipeWheat?.text || null,
                                    c4Calendar: {
                                        normalSeedPrice,
                                        fairSeedPrice,
                                        fairParcelPrice,
                                        fairDecorPrice,
                                        fishFestPrice,
                                        fishFestMaxCatch,
                                        frostWarnPresent: Boolean(frostWarnText),
                                        harvestWheatPrice,
                                        hasSpecialHarvestQuest,
                                        festivalSettledWheatTotal: festivalSettled?.items?.[0]?.total || 0,
                                        freezeOrePrice,
                                        freezeCropsPaused: Boolean(freezeGrowth?.frozenByWinter),
                                        winterWeatherMode,
                                    },
                                    c5Miyo: {
                                        exists: miyoExists,
                                        lv2Ok: Boolean(lv2Res?.ok),
                                        lv3Ok: Boolean(lv3Res?.ok),
                                        finalLevel: app.miyo.level,
                                        mode: app.miyo.mode,
                                        acted: miyoActed,
                                        wheatDelta: wheatAfterMiyo - wheatBeforeMiyo,
                                        replanted: miyoReplanted,
                                        freezeReplantBlocked: miyoFreezeReplantBlocked,
                                        spawnedDrops: dropsAfter > dropsBefore,
                                    },
                                    d2Economy: {
                                        startGoldIs150,
                                        toolLv2Cost,
                                        toolLv3Cost,
                                        spring4WeekIncome,
                                        spring4WeekInBand,
                                        spring4WeekRank,
                                        miyoHalfWeightOk,
                                        fourTiersOk,
                                        adjParcelsOk,
                                        legacyMiyoJoinedOk,
                                        shippingBonusPctIs20: Math.abs(bonuses.shippingBonusPct - 0.2) < 0.001,
                                    },
                                    d3BiomeWood: {
                                        pondParcelCount: pondParcels.length,
                                        allPondParcelsHaveWater,
                                        allPondBanksGentle,
                                        noCopyPastePonds,
                                        branchingRiversOk,
                                        riverCount: (app.macro.rivers || []).length,
                                        pondCount: (app.macro.ponds || []).length,
                                        hubQuarryDryOk,
                                        outerOresDryOk,
                                        pondParcels,
                                        forestReserveCount: forestReserveParcels.length,
                                        forestReserveCountOk,
                                        reserveTreeCount: reserveTrees.length,
                                        reserveHasDenseTrees,
                                        axeChopFelled: Boolean(chopResult?.felled),
                                        woodGain: woodAfterChop - woodBeforeChop,
                                        choppedKeySaved,
                                        choppedInReserveBeforeRebuild,
                                        woodCraftOk,
                                        forestRebuildOk,
                                        persistChopKey: persistChopTarget?.key || null,
                                    },
                                    d4MiyoClones: {
                                        legacyMigrationOk,
                                        recruitCostsOk,
                                        distinctAccentsOk,
                                        farCulledOk,
                                        nameplateHiddenFarOk,
                                        offchunkSleepOk,
                                        woodFromSleepMiyo: woodAfterSleepMiyo - woodBeforeSleepMiyo,
                                        mapMarkersCount,
                                        sleepReportsCount: sleepReports.length,
                                    },
                                    d5OutpostBuildings: {
                                        opHubBlockedOnCenter,
                                        opBuilt,
                                        all3Built,
                                        localOnlyOk,
                                        monumentCapOk,
                                        staffAssignedOk,
                                        opBedOk,
                                        opStaffInteractOk,
                                        shipBonusesAppliedOk,
                                        settledBarnBonusGold: settledD5.barnBonusGold,
                                        settledMonumentBonusGold: settledD5.monumentBonusGold,
                                    },
                                    e2Escalation: {
                                        parcelEscalationOk,
                                        outpostEscalationOk,
                                        parcelBuildingEscalationOk,
                                        liveOrdersOk,
                                        miyoUpgradeEscalationOk,
                                        barnShippingPromptOk,
                                        decorPricesFrozenOk,
                                        aCosts: [aLv2, aLv3],
                                        bCosts: [bLv2, bLv3],
                                        cCosts: [cLv2, cLv3],
                                        mbCharged,
                                        barnBinPrompt: barnBinInter?.prompt || null,
                                    },
                                    d1Fixes: {
                                        binPlacedNoStonePath,
                                        binRemovedClean,
                                        starterBinNoFreePath,
                                        hoeOnPathBlocked: !hoeOnPathEval.valid && pathSurvivedHoe,
                                        hoeOnPierBlocked: !hoeOnPierEval.valid && pierSurvivedHoe,
                                        scytheCollapsesTo1x1: noRipeScytheTargets.length === 1,
                                        allProtectedWhenNoRipe,
                                        mixedOnlyHarvestedRipe,
                                        barehandOk: barehandActive && barehandToolsHidden && barehandBtnVisible && barehandCursorHidden,
                                        pointerBannerHidden,
                                        miyoBangsClear,
                                        bedBeatsMiyo,
                                        npcBeatsMiyo,
                                    },
                                };
                            }"""
                        )
                        page.wait_for_timeout(350)
                        sera_escalation_ui_ok = page.evaluate(
                            """() => {
                                const txt = document.getElementById('npc-shop-content')?.textContent || '';
                                return (
                                    txt.includes('영토 3/25 체증 적용') &&
                                    txt.includes('2호 개척 지부') &&
                                    txt.includes('2번째 수확 창고')
                                );
                            }"""
                        )
                        sera_shot = SCREENSHOT_DIR / f"{label}_sera_shop.png"
                        page.screenshot(path=str(sera_shot))
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(200)

                        # Check Miyo A staff-assignment warning & Miyo B escalated upgrade cost DOM
                        page.evaluate(
                            """() => {
                                const app = window.__GAME__;
                                if (!app) return;
                                const mA = app.miyoManager.getById('A');
                                const mB = app.miyoManager.getById('B');
                                if (mA) { mA._prevMode = mA.mode; mA.mode = 'assist'; app.npcModal.open(mA.def); }
                            }"""
                        )
                        page.wait_for_selector("#npc-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(200)
                        miyo_a_warn_ok = page.evaluate(
                            """() => {
                                const warn = document.querySelector('.miyo-staff-warn')?.textContent || '';
                                const app = window.__GAME__;
                                const mA = app?.miyoManager?.getById('A');
                                if (mA && mA._prevMode) { mA.mode = mA._prevMode; delete mA._prevMode; }
                                return warn.includes('동행 보조에서 해제됩니다');
                            }"""
                        )
                        page.evaluate(
                            """() => {
                                const app = window.__GAME__;
                                const mB = app?.miyoManager?.getById('B');
                                if (!mB) return;
                                mB._prevLv = mB.level;
                                mB.level = 1;
                                app.npcModal.open(mB.def);
                            }"""
                        )
                        page.wait_for_timeout(200)
                        miyo_b_ui_cost_ok = page.evaluate(
                            """() => {
                                const btn = document.querySelector('[data-upgrade-lv="2"]')?.textContent || '';
                                const txt = document.getElementById('npc-shop-content')?.textContent || '';
                                const app = window.__GAME__;
                                const mB = app?.miyoManager?.getById('B');
                                if (mB && mB._prevLv) { mB.level = mB._prevLv; delete mB._prevLv; }
                                return btn.includes('1,100G') && txt.includes('복제체 +30%');
                            }"""
                        )
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(160)

                        # Open Miyo standing modal & capture screenshot
                        page.evaluate("() => { const app = window.__GAME__; if (app?.miyo) app.npcModal.open(app.miyo.def); }")
                        page.wait_for_selector("#npc-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(350)
                        miyo_modal_ok = page.evaluate(
                            """() => {
                                const img = document.getElementById('npc-portrait-img');
                                return Boolean(
                                    img && img.getAttribute('src')?.includes('miyo.webp') &&
                                    document.querySelectorAll('.miyo-mode-card').length === 4 &&
                                    document.querySelectorAll('.miyo-roster-pill').length === 3 &&
                                    document.querySelectorAll('.miyo-roster-row').length === 3 &&
                                    document.getElementById('miyo-parcel-select')
                                );
                            }"""
                        )
                        miyo_shot = SCREENSHOT_DIR / f"{label}_miyo_modal.png"
                        page.screenshot(path=str(miyo_shot))
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(220)

                        # Open 4-tab Outpost Unified Hub modal on desktop & click all 4 tabs
                        page.evaluate(
                            """() => {
                                const app = window.__GAME__;
                                const op = app?.parcelBuildings?.getOutpost(-1, -1);
                                const mC = app?.miyoManager?.getById('C');
                                if (op && mC) app.npcModal.openOutpostHub(mC.def, op, 'broker');
                            }"""
                        )
                        page.wait_for_selector("#npc-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(280)
                        outpost_tabs_ok = page.evaluate(
                            "() => document.querySelectorAll('#npc-hub-tabs .npc-hub-tab-btn').length === 4"
                        )
                        if outpost_tabs_ok:
                            for tid in ["merchant", "blacksmith", "helper", "broker"]:
                                page.locator(f"[data-hub-tab='{tid}']").click(timeout=5000)
                                page.wait_for_timeout(160)
                        outpost_shot = SCREENSHOT_DIR / f"{label}_outpost_hub.png"
                        page.screenshot(path=str(outpost_shot))
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(200)

                        village_shot = SCREENSHOT_DIR / f"{label}_village_upgraded.png"
                        page.screenshot(path=str(village_shot))

                        # ---- E3 (v0.21) Verification: Passable Fence/Arch, Wildlife Defense/Raid, 5 Interior Items & 4th Hotbar Tab ----
                        e3_checks = page.evaluate(
                            """() => {
                                const app = window.__GAME__;
                                if (!app) return { ok: false, reason: 'no app' };
                                const tg = app.tileGrid;
                                const eco = app.economy;
                                const wl = app.wildlifeManager;
                                const col = app.collision;

                                // 1. 4th Hotbar tab [꾸미기] & 10-button cap
                                const startTab = app.activeTabIdx;
                                const tabIds = [];
                                const tabBtnCounts = [];
                                for (let i = 0; i < 4; i++) {
                                    app._setHotbarTab(i, false);
                                    tabIds.push(app.hud.activeTabIdx);
                                    tabBtnCounts.push(document.querySelectorAll('#hotbar button').length);
                                }
                                app._setHotbarTab(3, false); // keep on decor tab briefly
                                const decorTabLabels = [...document.querySelectorAll('#hotbar .hotbar-slot .hb-label')].map(e => e.textContent.trim());
                                app._setHotbarTab(startTab, false);

                                // 2. Craft all 5 interior items via EconomySystem (exact costs check)
                                eco.gold = 2000;
                                eco.inventory.wood = 40;
                                eco.inventory.stone = 20;
                                eco.inventory.wheat = 10;
                                const preGold = eco.gold;
                                const preWood = eco.inventory.wood;
                                const preStone = eco.inventory.stone;
                                const preWheat = eco.inventory.wheat;
                                const ids = ['wood_bench', 'flower_planter', 'stone_well', 'wooden_arch', 'scarecrow'];
                                const craftResults = {};
                                for (const id of ids) {
                                    eco.inventory[id] = 0;
                                    craftResults[id] = eco.craftInteriorItem(id).ok;
                                }
                                const spentOk =
                                    eco.gold === preGold - (45 + 35 + 140 + 110 + 80) &&
                                    eco.inventory.wood === preWood - (4 + 3 + 6 + 8 + 5) &&
                                    eco.inventory.stone === preStone - 8 &&
                                    eco.inventory.wheat === preWheat - 2;

                                // 3. Place all 5 interior items on clear flat owned tiles near hub farm
                                const placeSpots = [
                                    ['wood_bench', -8, 6],
                                    ['flower_planter', -7, 6],
                                    ['stone_well', -6, 6],
                                    ['wooden_arch', -7, -2], // directly over starter stone_path!
                                    ['scarecrow', -14, 12],
                                ];
                                const placedOk = {};
                                for (const [id, tx, tz] of placeSpots) {
                                    const r = tg.applyAction([[tx, tz]], id, eco.inventory);
                                    placedOk[id] = r.actedCount === 1;
                                }
                                app._syncDynamicColliders();

                                // Check InstancedMesh counts
                                const instCounts = {
                                    wood_bench: tg.benchInst.count,
                                    flower_planter: tg.planterBoxInst.count,
                                    stone_well: tg.wellStoneInst.count,
                                    wooden_arch: tg.archWoodInst.count,
                                    scarecrow: tg.scarecrowInst.count,
                                };

                                // 4. Passable fence & wooden_arch collider verification (stone_well stays solid)
                                const fenceTile = [-12, 6];
                                tg.tiles.set(`${fenceTile[0]},${fenceTile[1]}`, { floor: null, obj: 'fence', stage: 0, watered: false, meta: null });
                                tg.rebuildVisuals();
                                app._syncDynamicColliders();
                                const fWx = (fenceTile[0] + 0.5) * 2.5;
                                const fWz = (fenceTile[1] + 0.5) * 2.5;
                                const archWx = (-7 + 0.5) * 2.5;
                                const archWz = (-2 + 0.5) * 2.5;
                                const wellWx = (-6 + 0.5) * 2.5;
                                const wellWz = (6 + 0.5) * 2.5;
                                const fenceBlocked = col.isPositionBlocked(fWx, fWz, 0.55);
                                const archBlocked = col.isPositionBlocked(archWx, archWz, 0.55);
                                const wellBlocked = col.isPositionBlocked(wellWx, wellWz, 0.55);
                                const infraColliderCount = tg.getInfraColliders().length;

                                // 5. Area scythe (Lv.3) MUST NOT destroy interior items!
                                const prevToolLv = eco.toolLevel;
                                eco.toolLevel = 3;
                                // Put ripe wheat next to bench so area scythe runs 3x3
                                tg.tiles.set('-8,7', { floor: 'tilled_soil', obj: 'wheat', stage: 2, watered: false, meta: null });
                                tg.rebuildVisuals();
                                const areaTargets = [[-9,5],[-8,5],[-7,5],[-9,6],[-8,6],[-7,6],[-9,7],[-8,7],[-7,7]];
                                tg.applyAction(areaTargets, 'scythe', eco.inventory);
                                const benchSurvivedAreaScythe = tg.getTile(-8, 6)?.obj === 'wood_bench';
                                // Single 1x1 scythe MUST remove & refund wood_bench!
                                const beforeBenchInv = eco.inventory.wood_bench || 0;
                                const singleRem = tg.applyAction([[-8, 6]], 'scythe', eco.inventory);
                                const benchRefunded = singleRem.actedCount === 1 && eco.inventory.wood_bench === beforeBenchInv + 1 && !tg.getTile(-8, 6);
                                // Re-place wood_bench for persistence check
                                tg.applyAction([[-8, 6]], 'wood_bench', eco.inventory);
                                eco.toolLevel = prevToolLv;

                                // 6. Wildlife protection & non-combat AI checks
                                // (a) Scarecrow protects crop within radius 5 tiles
                                tg.tiles.set('-12,12', { floor: 'tilled_soil', obj: 'wheat', stage: 2, watered: false, meta: null });
                                const scProt = tg.isCropProtectedFromWildlife(-12, 12);
                                // (b) Closed fence enclosure protects inner crop
                                for (let fx = 6; fx <= 8; fx++) {
                                    for (let fz = 6; fz <= 8; fz++) {
                                        if (fx === 7 && fz === 7) continue;
                                        tg.tiles.set(`${fx},${fz}`, { floor: null, obj: 'fence', stage: 0, watered: false, meta: null });
                                    }
                                }
                                tg.tiles.set('7,7', { floor: 'tilled_soil', obj: 'wheat', stage: 2, watered: false, meta: null });
                                const encProt = tg.isCropProtectedFromWildlife(7, 7);
                                // (c) Unprotected far crop
                                tg.tiles.set('18,18', { floor: 'tilled_soil', obj: 'wheat', stage: 2, watered: false, meta: null });
                                const unprotCheck = tg.isCropProtectedFromWildlife(18, 18);
                                tg.rebuildVisuals();

                                // Live fence blocking test
                                wl.clearAll();
                                wl.resetNightCounters();
                                const encTarget = { tx: 7, tz: 7, wx: 7.5 * 2.5, wz: 7.5 * 2.5 };
                                const cFence = wl.spawnCritterNearTarget(encTarget, { x: 40, z: 40 }, 'rabbit', { x: 7.5 * 2.5, z: 10.5 * 2.5 });
                                for (let i = 0; i < 40; i++) wl.update(0.05, i * 0.05, { phase: 'night' }, { x: 40, z: 40 }, false);
                                const blockedByFenceLive = wl.nightBlockedByFence > 0 && cFence.state !== 'nibble';

                                // Live scarecrow blocking test
                                wl.clearAll();
                                wl.resetNightCounters();
                                const scTarget = { tx: -12, tz: 12, wx: -11.5 * 2.5, wz: 12.5 * 2.5 };
                                const cSc = wl.spawnCritterNearTarget(scTarget, { x: 40, z: 40 }, 'raccoon', { x: -11.5 * 2.5, z: 18.0 * 2.5 });
                                for (let i = 0; i < 40; i++) wl.update(0.05, i * 0.05, { phase: 'night' }, { x: 40, z: 40 }, false);
                                const blockedByScarecrowLive = wl.nightBlockedByScarecrow > 0 && cSc.state !== 'nibble';

                                // Player proximity scare test (< 5.5u -> immediate flee)
                                wl.clearAll();
                                const cScare = wl.spawnCritterNearTarget({ tx: 18, tz: 18, wx: 46.25, wz: 46.25 }, { x: 0, z: 0 }, 'fox', { x: 40, z: 40 });
                                wl.update(0.05, 0.05, { phase: 'night' }, { x: 38, z: 40 }, false);
                                const playerScareOk = cScare.state === 'flee';
                                wl.clearAll();

                                // Overnight raid resolution: unprotected crop loses max 1-2 tiles, protected crops stay stage 2!
                                wl.resetNightCounters();
                                const overnightRes = wl.resolveOvernightRaid(5, { forceChance: 1.0 });
                                const encSurvived = tg.getTile(7, 7)?.stage === 2;
                                const scSurvived = tg.getTile(-12, 12)?.stage === 2;
                                const unprotRaided = overnightRes.raidedCount >= 1 && overnightRes.raidedCount <= 2;

                                // Check morning report renders wildlife chip cleanly
                                app.morningReportModal.open({
                                    day: 5,
                                    settled: { items: [], totalGold: 0 },
                                    cropGrowth: {},
                                    wildlifeReport: overnightRes,
                                    regenOres: 0,
                                    recoveredFishingSpots: 0,
                                    questRefreshed: 0,
                                    nextFeaturedItemId: 'wheat',
                                    newGold: eco.gold,
                                });
                                const mrWildlifeText = document.querySelector('#mr-body .chip-wildlife-raid, #mr-body .chip-wildlife-safe')?.textContent || '';
                                app.morningReportModal.close();

                                // Merge E3 interior tile changes into existing localStorage save without clobbering legacy dayNight/selectedId test fixture
                                const rawSaveE3 = JSON.parse(localStorage.getItem('townlife_save_v1') || '{}');
                                rawSaveE3.modifiedTiles = app.tileGrid.serialize();
                                rawSaveE3.dayNight = { day: 7, timeOfDay: 0.35 };
                                if (rawSaveE3.miyos) rawSaveE3.miyos.selectedId = 'B';
                                localStorage.setItem('townlife_save_v1', JSON.stringify(rawSaveE3));

                                const ok = Boolean(
                                    tabIds.length === 4 &&
                                    tabBtnCounts.every(n => n === 10) &&
                                    decorTabLabels.includes('허수아비') &&
                                    Object.values(craftResults).every(Boolean) &&
                                    spentOk &&
                                    Object.values(placedOk).every(Boolean) &&
                                    Object.values(instCounts).every(v => v >= 1) &&
                                    !fenceBlocked && !archBlocked && wellBlocked &&
                                    benchSurvivedAreaScythe && benchRefunded &&
                                    scProt.protected && scProt.reason === 'scarecrow' &&
                                    encProt.protected && encProt.reason === 'fence_enclosure' &&
                                    !unprotCheck.protected &&
                                    blockedByFenceLive && blockedByScarecrowLive && playerScareOk &&
                                    encSurvived && scSurvived && unprotRaided &&
                                    overnightRes.raidedCount >= 1 && overnightRes.raidedCount <= 2 &&
                                    mrWildlifeText.includes('들짐승')
                                );

                                return {
                                    ok,
                                    tabBtnCounts,
                                    decorTabLabels,
                                    craftResults,
                                    spentOk,
                                    placedOk,
                                    instCounts,
                                    fenceBlocked,
                                    archBlocked,
                                    wellBlocked,
                                    infraColliderCount,
                                    benchSurvivedAreaScythe,
                                    benchRefunded,
                                    scProtReason: scProt.reason,
                                    encProtReason: encProt.reason,
                                    unprotProtected: unprotCheck.protected,
                                    blockedByFenceLive,
                                    blockedByScarecrowLive,
                                    playerScareOk,
                                    overnightRes,
                                    encSurvived,
                                    scSurvived,
                                    unprotRaided,
                                    mrWildlifeText,
                                };
                            }"""
                        )

                        # Open Nina Blacksmith modal to verify 5-item interior crafting section visually
                        page.evaluate("() => { const app = window.__GAME__; const nina = app?.npcManager?.npcs?.find(n => n.def.shopType === 'blacksmith'); if (nina) app.npcModal.open(nina.def); }")
                        page.wait_for_selector("#npc-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(240)
                        nina_interior_ui_ok = page.evaluate(
                            "() => document.querySelectorAll('.interior-decor-section [data-craft-interior]').length === 5"
                        )
                        nina_shot = SCREENSHOT_DIR / f"{label}_nina_interior.png"
                        page.screenshot(path=str(nina_shot))
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(160)

                        # Switch hotbar to 4th [꾸미기] tab & take screenshot
                        page.evaluate("() => window.__GAME__?._setHotbarTab(3, false)")
                        page.wait_for_timeout(160)
                        decor_bar_shot = SCREENSHOT_DIR / f"{label}_hotbar_decor.png"
                        page.screenshot(path=str(decor_bar_shot))

                        # Verify save/reload persistence
                        page.reload(wait_until="domcontentloaded", timeout=20000)
                        page.wait_for_timeout(wait_ms)
                        persisted = page.evaluate(
                            """() => {
                                const app = window.__GAME__;
                                if (!app) return null;
                                return {
                                    ownedDecor: [...(app.economy.villageUpgrades || [])],
                                    visibleDecorCount: [...app.villageDecor.slots.values()].filter((s) => s.group.visible).length,
                                    ownedParcels: app.parcelSystem.serialize(),
                                    tutorialCompletedIds: [...(app.tutorial?.completedIds || [])],
                                    migratedCalendarLabel: app.dayNight.getPhaseInfo().calendar?.shortLabel || null,
                                    miyoLevel: app.miyo?.level || 0,
                                    miyoMode: app.miyo?.mode || null,
                                    miyoAnchor: app.miyo?.anchor || null,
                                    miyoCloneCount: app.miyoManager?.getCount?.() || 0,
                                    miyoBParcel: app.miyoManager?.getById?.('B')?.assignedParcel || null,
                                    miyoBLevel: app.miyoManager?.getById?.('B')?.level || 0,
                                    miyoCMode: app.miyoManager?.getById?.('C')?.mode || null,
                                    miyoSelectedId: app.miyoManager?.selectedId || null,
                                    outpostStaffMiyo: app.parcelBuildings?.getOutpost?.(-1, -1)?.staffMiyoId || null,
                                    parcelBuildingsNeg1: app.parcelBuildings?.getParcelBuildings?.(-1, -1) || [],
                                    monumentBonusPct: app.parcelBuildings?.getGlobalMonumentBonus?.()?.pct || 0,
                                    choppedTrees: app.regionManager?.biomePcg?.serializeChoppedTrees?.() || [],
                                    forestProjects: app.parcelSystem?.serializeForestProjects?.() || {},
                                    interiorTiles: {
                                        wood_bench: app.tileGrid?.getTile?.(-8, 6)?.obj || null,
                                        flower_planter: app.tileGrid?.getTile?.(-7, 6)?.obj || null,
                                        stone_well: app.tileGrid?.getTile?.(-6, 6)?.obj || null,
                                        wooden_arch: app.tileGrid?.getTile?.(-7, -2)?.obj || null,
                                        scarecrow: app.tileGrid?.getTile?.(-14, 12)?.obj || null,
                                    },
                                };
                            }"""
                        )
                        page.evaluate("() => localStorage.removeItem('townlife_save_v1')")
                        functional_checks = {
                            **fc,
                            "e3WildlifeDecor": e3_checks,
                            "nina_interior_ui_ok": nina_interior_ui_ok,
                            "nina_interior_screenshot": str(nina_shot.relative_to(PROJECT_ROOT)),
                            "hotbar_decor_screenshot": str(decor_bar_shot.relative_to(PROJECT_ROOT)),
                            "sera_escalation_ui_ok": sera_escalation_ui_ok,
                            "miyo_a_warn_ok": miyo_a_warn_ok,
                            "miyo_b_ui_cost_ok": miyo_b_ui_cost_ok,
                            "miyo_modal_ok": miyo_modal_ok,
                            "outpost_tabs_ok": outpost_tabs_ok,
                            "outpost_hub_screenshot": str(outpost_shot.relative_to(PROJECT_ROOT)),
                            "miyo_modal_screenshot": str(miyo_shot.relative_to(PROJECT_ROOT)),
                            "sera_shop_screenshot": str(sera_shot.relative_to(PROJECT_ROOT)),
                            "village_upgraded_screenshot": str(village_shot.relative_to(PROJECT_ROOT)),
                            "persisted_after_reload": persisted,
                            "persistence_ok": bool(
                                persisted
                                and len(persisted.get("ownedDecor", [])) == 5
                                and persisted.get("visibleDecorCount") == 5
                                and "till_soil" in (persisted.get("tutorialCompletedIds") or [])
                                and persisted.get("migratedCalendarLabel") == "Y1 여름 W3"
                                and persisted.get("miyoLevel") == 3
                                and persisted.get("miyoMode") == "zone"
                                and persisted.get("miyoCloneCount") == 3
                                and persisted.get("miyoBParcel") == "-1,-1"
                                and persisted.get("miyoBLevel") == 3
                                and persisted.get("miyoCMode") == "staff"
                                and persisted.get("miyoSelectedId") == "B"
                                and persisted.get("outpostStaffMiyo") == "C"
                                and set(persisted.get("parcelBuildingsNeg1") or []) == {"parcel_barn", "parcel_mill", "parcel_monument"}
                                and abs((persisted.get("monumentBonusPct") or 0) - 0.02) < 0.001
                                and bool(fc.get("d3BiomeWood", {}).get("persistChopKey") in (persisted.get("choppedTrees") or []))
                                and "-1,-1" in (persisted.get("forestProjects") or {})
                                and persisted.get("interiorTiles") == {
                                    "wood_bench": "wood_bench",
                                    "flower_planter": "flower_planter",
                                    "stone_well": "stone_well",
                                    "wooden_arch": "wooden_arch",
                                    "scarecrow": "scarecrow",
                                }
                            ),
                        }
                    except Exception as exc:
                        functional_checks = {"ok": False, "error": str(exc)}

                # Distinguish CDN offline errors (e.g. sandboxed network) from local JS/asset errors
                cdn_offline = len(local_failed) == 0 and any(
                    "cdn.jsdelivr.net" in e for e in external_failed
                )
                non_cdn_console_errors = [
                    e
                    for e in console_errors
                    if "cdn.jsdelivr.net" not in e
                    and "ERR_NAME_NOT_RESOLVED" not in e
                    and not (cdn_offline and "ERR_INTERNET_DISCONNECTED" in e)
                ]
                mode_ok = (
                    len(page_errors) == 0
                    and len(local_failed) == 0
                    and len(non_cdn_console_errors) == 0
                    and metrics["canvasWidth"] > 0
                    and metrics["canvasHeight"] > 0
                )

                report[mode_name] = {
                    "ok": mode_ok,
                    "cdn_offline": cdn_offline,
                    "metrics": metrics,
                    "map_modal_opened": map_modal_opened,
                    "map_modal_screenshot": map_modal_screenshot,
                    "guide_modal_opened": guide_modal_opened,
                    "guide_modal_screenshot": guide_modal_screenshot,
                    "guide_tutorial_tab_ok": guide_tutorial_tab_ok,
                    "guide_seasons_tab_ok": guide_seasons_tab_ok,
                    "guide_miyo_tab_ok": guide_miyo_tab_ok,
                    "mobile_miyo_modal_ok": mobile_miyo_modal_ok,
                    "mobile_miyo_screenshot": mobile_miyo_screenshot,
                    "mobile_outpost_modal_ok": mobile_outpost_modal_ok,
                    "mobile_outpost_screenshot": mobile_outpost_screenshot,
                    "calendar_modal_opened": calendar_modal_opened,
                    "calendar_modal_screenshot": calendar_modal_screenshot,
                    "day_chip_overlap": day_chip_overlap,
                    "tutorial_info": tutorial_info,
                    "obelisk_count_text": obelisk_count_text,
                    "obelisk_list_text": obelisk_list_text,
                    "parcel_panel_text": parcel_panel_text,
                    "hotbar_tab_switched": hotbar_tab_switched,
                    "hotbar_all_tabs_ok": hotbar_all_tabs_ok,
                    "hotbar_infra_screenshot": hotbar_infra_screenshot,
                    "quest_tracker_visible": quest_info["visible"],
                    "quest_tracker_label": quest_info["label"],
                    "quest_tracker_text": quest_info["text"],
                    "functional_checks": functional_checks,
                    "screenshot": str(shot_path.relative_to(PROJECT_ROOT)),
                    "console_errors": console_errors,
                    "non_cdn_console_errors": non_cdn_console_errors,
                    "page_errors": page_errors,
                }
                report["local_http_errors"].extend(local_failed)
                report["external_network_notes"].extend(external_failed)

                if not mode_ok:
                    report["ok"] = False

                context.close()

            browser.close()
    except Exception as exc:
        report["ok"] = False
        report["fatal_error"] = str(exc)
    finally:
        httpd.shutdown()
        httpd.server_close()

    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify TownLife JS syntax and browser runtime health.")
    parser.add_argument("--quick", action="store_true", help="Run only static JS syntax checks (fast, no browser)")
    parser.add_argument("--label", default="manual", help="Label prefix for saved screenshots")
    parser.add_argument("--wait-ms", type=int, default=2500, help="Wait ms after page load before inspecting")
    parser.add_argument("--out", default="", help="Optional path to write JSON report")
    args = parser.parse_args()

    syntax = check_js_syntax()
    result: dict[str, Any] = {
        "ok": syntax["ok"],
        "syntax": syntax,
        "browser": None,
    }

    if not args.quick and syntax["ok"]:
        browser = run_browser_check(label=args.label, wait_ms=args.wait_ms)
        result["browser"] = browser
        result["ok"] = bool(syntax["ok"] and browser.get("ok", False))

    text = json.dumps(result, ensure_ascii=False, indent=2)
    if args.out:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(text, encoding="utf-8")
    print(text)
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
