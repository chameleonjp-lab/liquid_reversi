"""Keep the outer cells visible and tappable as the browser's visible area changes."""
from online import HOME, STATE, wait_board, wait_top_view


VIEWPORT = """() => {
    const native = window.visualViewport;
    const viewport = new EventTarget();
    let override;
    for (const key of ['width', 'height', 'pageLeft', 'pageTop']) {
        Object.defineProperty(viewport, key, {get: () => override?.[key] ?? native[key]});
    }
    native.addEventListener('resize', () => viewport.dispatchEvent(new Event('resize')));
    Object.defineProperty(window, 'visualViewport', {value: viewport});
    window.setVisibleArea = (area, event = 'resize') => {
        override = area;
        viewport.dispatchEvent(new Event(event));
    };
}"""

FIND_BOARD = """() => {
    const project = THREE.Vector3.prototype.project;
    THREE.Vector3.prototype.project = function (camera) {
        if (camera.isPerspectiveCamera) window.boardCamera = camera;
        return project.call(this, camera);
    };
    window.boardPoint = (x, z) => {
        const canvas = document.querySelector('#canvas-container canvas').getBoundingClientRect();
        const point = new THREE.Vector3(x, 0, z).project(boardCamera);
        return [canvas.left + (point.x + 1) * canvas.width / 2,
            canvas.top + (1 - point.y) * canvas.height / 2];
    };
}"""

BOARD_FITS = """() => {
    if (!window.boardCamera) return false;
    const viewport = visualViewport;
    const hud = document.querySelector('#gameHud').getBoundingClientRect();
    const bottom = Math.min(viewport.pageTop + viewport.height,
        ...Array.from(document.querySelectorAll('#reconnectPanel, #resultWaitBanner'))
            .filter(el => el.offsetHeight).map(el => el.getBoundingClientRect().top));
    const half = session.boardSize / 2;
    return [-half, half].every(x => [-half, half].every(z => {
        const [px, py] = boardPoint(x, z);
        return px >= viewport.pageLeft + 2 && px <= viewport.pageLeft + viewport.width - 2 &&
            py >= hud.bottom + 2 && py <= bottom - 2;
    }));
}"""


def check(browser):
    context = browser.new_context(
        viewport={"width": 402, "height": 700}, is_mobile=True, has_touch=True, locale="ja-JP"
    )
    context.route("**/rest/v1/rpc/lab_record_play_start_v1", lambda route: route.fulfill(json=True))
    context.add_init_script(f"({VIEWPORT})()")
    page = context.new_page()
    for size in (6, 8, 10):
        page.set_viewport_size({"width": 402, "height": 700})
        page.goto(HOME)
        page.evaluate(FIND_BOARD)
        page.locator(f'[data-size="{size}"]').tap()
        page.locator('[data-mode="pvp"]').tap()
        page.locator('#startGameBtn').tap()

        page.set_viewport_size({"width": 402, "height": 430})
        page.wait_for_function("document.querySelector('#canvas-container canvas').clientHeight === 430")
        page.wait_for_function(BOARD_FITS, timeout=5000)
        page.locator('#viewToggleBtn').tap()
        wait_top_view(page)
        page.wait_for_function(BOARD_FITS, timeout=5000)

        # Reproduce an in-app browser that reports a smaller visual viewport than innerHeight.
        page.set_viewport_size({"width": 402, "height": 700})
        page.evaluate("setVisibleArea({width: 380, height: 500, pageLeft: 11, pageTop: 32})")
        page.wait_for_function(BOARD_FITS, timeout=5000)

        # A clock, status message and reconnect countdown can reduce the remaining space.
        page.evaluate("""() => {
            document.querySelector('#onlineTurnClock').hidden = false;
            document.querySelector('#reconnectPanel').hidden = false;
            const note = document.querySelector('#onlineConnectionNote');
            note.textContent = '接続を確認中です';
            note.classList.add('visible');
            setVisibleArea({width: 380, height: 420, pageLeft: 11, pageTop: 56}, 'scroll');
        }""")
        page.wait_for_function(BOARD_FITS, timeout=5000)
        page.evaluate("""async () => {
            document.querySelector('#reconnectPanel').hidden = true;
            document.querySelector('#onlineConnectionNote').classList.remove('visible');
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }""")

        # The projected top row must respond to a touch after the visible area moves.
        page.touchscreen.tap(*page.evaluate("boardPoint(0.5 - session.boardSize / 2, 0.5 - session.boardSize / 2)"))
        wait_board(page, 1)
        assert page.evaluate(STATE)["history"][0] == {"r": 0, "c": 0, "p": 1}

        page.evaluate("setVisibleArea(null)")
        page.set_viewport_size({"width": 874, "height": 402})
        page.wait_for_function("document.querySelector('#canvas-container canvas').clientWidth === 874")
        page.wait_for_function(BOARD_FITS, timeout=5000)
        corner = "session.boardSize / 2 - 0.5"
        page.touchscreen.tap(*page.evaluate(f"boardPoint({corner}, {corner})"))
        wait_board(page, 2)
        assert page.evaluate(STATE)["history"][1] == {"r": size - 1, "c": size - 1, "p": 0}
    context.close()
