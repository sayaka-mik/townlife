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


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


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

                # Check hotbar tab toggle & capture infra tab screenshot on BOTH desktop and mobile
                hotbar_tab_switched = None
                hotbar_infra_screenshot = None
                try:
                    tab_btn = page.locator("#hotbar-tab-btn")
                    if tab_btn.count() > 0:
                        before_lbl = tab_btn.inner_text()
                        tab_btn.click(timeout=1500)
                        page.wait_for_timeout(180)
                        after_lbl = tab_btn.inner_text()
                        hotbar_tab_switched = before_lbl != after_lbl
                        tab_shot = SCREENSHOT_DIR / f"{label}_{mode_name}_hotbar_infra.png"
                        page.screenshot(path=str(tab_shot))
                        hotbar_infra_screenshot = str(tab_shot.relative_to(PROJECT_ROOT))
                except Exception:
                    hotbar_tab_switched = False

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

                # Check Miyo standing modal open/close & mobile layout on mobile viewport
                mobile_miyo_modal_ok = None
                mobile_miyo_screenshot = None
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
                                    document.querySelectorAll('.miyo-mode-card').length === 3 &&
                                    document.documentElement.scrollWidth <= window.innerWidth + 2
                                );
                            }"""
                        )
                        m_shot = SCREENSHOT_DIR / f"{label}_mobile_miyo_modal.png"
                        page.screenshot(path=str(m_shot))
                        mobile_miyo_screenshot = str(m_shot.relative_to(PROJECT_ROOT))
                        page.locator("#npc-close-btn").click(timeout=2000)
                        page.wait_for_timeout(160)
                    except Exception:
                        mobile_miyo_modal_ok = False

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
                                app.economy.gold = 5000;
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

                                // 3. Shipping settlement bonus check (+15%)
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

                                // 5. C4 4-Season Week Calendar & 4 Festivals checks
                                // Spring W4 (day 4): pioneer_fair 20% discount
                                app.economy.setCalendarDay(4);
                                const fairSeedPrice = app.economy.getBuyUnitPrice('wheat_seed', 4);
                                const normalSeedPrice = app.economy.getBuyUnitPrice('wheat_seed', 1);
                                const fairParcelPrice = app.economy.getParcelDiscountedPrice(380, 4);
                                const fairDecorPrice = app.economy.getDecorDiscountedCost(450, 4);

                                // Summer W4 (day 8): river_fish_fest 2.0x fish + 2x pier catches
                                app.economy.setCalendarDay(8);
                                const fishFestPrice = app.economy.getSellUnitPrice('river_fish', 8);
                                app.fishing.setSeasonEffects(app.economy.getCalendarEffects(8));
                                const fishFestMaxCatch = app.fishing.getMaxDailyCatches();

                                // Autumn W3 (day 11): frost warning check
                                const autumnW3Phase = app.dayNight.getPhaseInfo();
                                app.dayNight.day = 11;
                                const frostWarnText = app.dayNight.getPhaseInfo().calendar?.frostWarning?.text || null;

                                // Autumn W4 (day 12): grand_harvest 2.0x crop + special quest + festival-night shipping payout
                                app.dayNight.day = 12;
                                app.economy.setCalendarDay(12);
                                const harvestWheatPrice = app.economy.getSellUnitPrice('wheat', 12);
                                const harvestQuests = app.economy.refreshDailyQuests(12, app.seed);
                                const hasSpecialHarvestQuest = harvestQuests.some((q) => q.isSpecialFestival);
                                app.economy.shippingQueue = { wheat: 4 };
                                const festivalSettled = app.economy.settleShippingBinOnSleep(12);

                                // Winter W3 (day 15): deep_freeze crops frozen + ore 1.8x + snow weather
                                app.dayNight.day = 15;
                                app.dayNight.applyVisuals();
                                app.economy.setCalendarDay(15);
                                const freezeOrePrice = app.economy.getSellUnitPrice('iron_ore', 15);
                                const freezeGrowth = app.tileGrid.advanceDay(15);
                                const winterWeatherMode = app.seasonWeather?.mode || null;

                                // Restore day 15 (Winter W3) for winter snow screenshot? Restore clean day 1 first,
                                // then test reload persistence with legacy day: 7 (Summer W3)!
                                app.dayNight.day = 15;
                                app.dayNight.applyVisuals();
                                const savedLegacyDay = 7;

                                // 6. C5 Companion Helper NPC '미요' checks
                                const miyoExists = Boolean(app.miyo && app.miyo.group && app.miyo.group.parent);
                                app.economy.gold = Math.max(app.economy.gold, 2500);
                                app.economy.inventory.wheat_seed = 5;
                                const wheatBeforeMiyo = app.economy.inventory.wheat || 0;
                                app.miyo.setMode('assist', app.player.position);
                                const lv2Res = app.miyo.upgradeLevel();
                                const lv3Res = app.miyo.upgradeLevel();
                                app.miyo.setMode('zone', { x: 0, z: 0 });
                                // Test Lv.2+ auto-harvest + auto-replant + 3D harvestDrops spawn on ripe wheat tile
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

                                app._persistState();
                                const rawSave = JSON.parse(localStorage.getItem('townlife_save_v1') || '{}');
                                rawSave.dayNight = { day: savedLegacyDay, timeOfDay: 0.35 };
                                localStorage.setItem('townlife_save_v1', JSON.stringify(rawSave));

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
                                        spawnedDrops: dropsAfter > dropsBefore,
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
                        sera_shot = SCREENSHOT_DIR / f"{label}_sera_shop.png"
                        page.screenshot(path=str(sera_shot))
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(200)

                        # Open Miyo standing modal & capture screenshot
                        page.evaluate("() => { const app = window.__GAME__; if (app?.miyo) app.npcModal.open(app.miyo.def); }")
                        page.wait_for_selector("#npc-modal:not(.hidden)", timeout=3000)
                        page.wait_for_timeout(350)
                        miyo_modal_ok = page.evaluate(
                            """() => {
                                const img = document.getElementById('npc-portrait-img');
                                return Boolean(
                                    img && img.getAttribute('src')?.includes('miyo.webp') &&
                                    document.querySelectorAll('.miyo-mode-card').length === 3
                                );
                            }"""
                        )
                        miyo_shot = SCREENSHOT_DIR / f"{label}_miyo_modal.png"
                        page.screenshot(path=str(miyo_shot))
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(220)
                        village_shot = SCREENSHOT_DIR / f"{label}_village_upgraded.png"
                        page.screenshot(path=str(village_shot))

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
                                };
                            }"""
                        )
                        page.evaluate("() => localStorage.removeItem('townlife_save_v1')")
                        functional_checks = {
                            **fc,
                            "miyo_modal_ok": miyo_modal_ok,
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
                    "calendar_modal_opened": calendar_modal_opened,
                    "calendar_modal_screenshot": calendar_modal_screenshot,
                    "day_chip_overlap": day_chip_overlap,
                    "tutorial_info": tutorial_info,
                    "obelisk_count_text": obelisk_count_text,
                    "obelisk_list_text": obelisk_list_text,
                    "parcel_panel_text": parcel_panel_text,
                    "hotbar_tab_switched": hotbar_tab_switched,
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
