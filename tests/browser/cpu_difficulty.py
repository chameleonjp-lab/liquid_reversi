"""Exercise the default game and the translated rule sheets through the home screen."""
from playwright.sync_api import expect
from online import HOME, cell, wait_board, wait_top_view


def check(browser):
    with browser.new_context(viewport={"width": 402, "height": 700}, has_touch=True) as ctx:
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(HOME)
        for key, value in {"size": "6", "mode": "cpu", "diff": "3", "rule": "standard", "color": "1"}.items():
            active = "liquid-ink-black-active" if key == "color" else "liquid-pill-active"
            expect(page.locator(f".{active}[data-{key}]")).to_have_count(1)
            expect(page.locator(f".{active}[data-{key}]")).to_have_attribute(f"data-{key}", value)

        page.locator("#startGameBtn").tap()
        wait_board(page, 0)
        assert page.evaluate("""[session.boardSize, session.gameMode, session.cpuDifficulty,
            session.ruleMode, session.humanColor, session.currentTurn]""") == [6, "cpu", 3, "standard", 1, 1]
        page.locator("#viewToggleBtn").tap()
        wait_top_view(page)
        with page.expect_worker():
            page.touchscreen.tap(*cell(page, 1, 1))
        wait_board(page, 2)
        assert page.evaluate("session.canonicalMoveLog.map(m => m.p)") == [1, 0]
        page.goto(HOME)

        codes = page.locator("[data-lang]").evaluate_all("els => els.map(el => el.dataset.lang)")
        assert len(set(codes)) == 15
        for size in [(402, 700), (874, 402)]:
            page.set_viewport_size({"width": size[0], "height": size[1]})
            for code in codes:
                page.locator("#langBtn").tap()
                page.locator(f'[data-lang="{code}"]').tap()
                expect(page.locator('[data-diff="4"] #diffLabel4')).to_have_text(
                    page.evaluate("Language.packs[document.documentElement.lang].diff4"))
                page.locator("#homeRulesBtn").tap()
                expect(page.locator("#rulesModal")).to_be_visible()
                assert page.evaluate("""code => {
                    const pack = Language.packs[code];
                    const box = document.querySelector("#rulesModal .modal-box");
                    const rows = Array.from(box.querySelectorAll("li"), el => el.textContent);
                    const pairs = [["standardRule","standardRuleHelp"], ["fairRule","fairRuleHelp"],
                        ["secDiff","cpuRuleHelp"]];
                    return document.documentElement.lang === code &&
                        pairs.every(([label, help], i) => pack[label] && pack[help] &&
                            rows[i] === pack[label] + "　" + pack[help]) &&
                        rows.length === pack.rules.length + 3 &&
                        rows.every(row => !/undefined|\\{\\w+\\}/.test(row)) &&
                        box.scrollWidth <= box.clientWidth + 1;
                }""", code), (code, size)
                if code == "en":
                    expect(page.locator("#diffLabel4")).to_have_text("Devil")
                    rules = page.locator("#rulesModal li")
                    expect(rules.nth(1)).to_contain_text("Devil")
                    expect(rules.nth(2)).to_contain_text("Devil")
                close = page.locator("#closeRulesBtn")
                close.scroll_into_view_if_needed()
                expect(close).to_be_in_viewport(ratio=0.99)
                close.tap()
                expect(page.locator("#rulesModal")).to_be_hidden()
        for theme in ["ink", "cafe"]:
            page.goto(HOME.rstrip("/") + "/?theme=" + theme)
            expect(page.locator('.liquid-pill-active[data-diff]')).to_have_attribute("data-diff", "3")
            assert page.evaluate("session.cpuDifficulty") == 3
            page.locator('[data-diff="4"]').tap()
            page.locator('[data-rule="fair"]').tap()
            page.locator('[data-color="0"]').tap()
            page.locator("#startGameBtn").tap()
            wait_board(page, 0)
            assert page.evaluate("session.fairHandicapCell") == {"r": 0, "c": 3}
            assert page.evaluate("""() => {
                for (const n of [6, 8, 10]) {
                    session.boardSize = n;
                    BoardView.rebuildBoardMeshes(n);
                    for (const mode of ["cpu", "pvp"]) {
                        session.gameMode = mode;
                        for (const lv of [1, 2, 3, 4]) {
                            session.cpuDifficulty = lv;
                            for (const rule of ["standard", "fair"]) {
                                session.homeRuleMode = rule;
                                session.humanColor = rule === "fair" ? 0 : 1;
                                Match.resetGame();
                                const expected = rule === "standard" ? null :
                                    mode === "cpu" && lv === 4 ? (n === 6 ? {r:0,c:3} : {r:1,c:1}) :
                                    BoardRules.pickFairHandicapCell(n, session.fairMatchSeed);
                                if (JSON.stringify(expected) !== JSON.stringify(session.fairHandicapCell) ||
                                    session.currentTurn !== session.humanColor ||
                                    !BoardRules.validateRoomBoard(OthellolCore.exportState())) return false;
                            }
                        }
                    }
                }
                return true;
            }"""), theme
        assert not errors, errors
