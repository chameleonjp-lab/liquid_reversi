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
    const {width, height, pageTop, pageLeft} = visualViewport;
    const area = document.querySelector('#boardArea').getBoundingClientRect();
    const half = session.boardSize / 2;
    if (area.width < 1 || area.height < 1) return false;
    const xs = [], ys = [];
    for (const x of [-half, half]) for (const z of [-half, half]) {
        const [px, py] = boardPoint(x, z);
        const depth = new THREE.Vector3(x, 0, z).project(boardCamera).z;
        if (Math.abs(depth) >= 1 || px < Math.max(area.left, pageLeft) ||
            px > Math.min(area.right, pageLeft + width) || py < Math.max(area.top, pageTop) ||
            py > Math.min(area.bottom, pageTop + height)) return false;
        xs.push(px);
        ys.push(py);
    }
    const boardLeft = Math.min(...xs), boardRight = Math.max(...xs);
    const boardTop = Math.min(...ys), boardBottom = Math.max(...ys);
    for (const panel of document.querySelectorAll('#gameHud, #reconnectPanel, #resultWaitBanner')) {
        const r = panel.getBoundingClientRect();
        if (r.width && r.height && r.left < boardRight && r.right > boardLeft &&
            r.top < boardBottom && r.bottom > boardTop) return false;
    }
    return true;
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
        page.evaluate("setVisibleArea({width: 320, height: 310, pageLeft: 20, pageTop: 56})")
        page.wait_for_function(BOARD_FITS, timeout=5000)
        page.evaluate("""async () => {
            setVisibleArea({width: 380, height: 420, pageLeft: 11, pageTop: 56});
            document.querySelector('#reconnectPanel').hidden = true;
            document.querySelector('#onlineConnectionNote').classList.remove('visible');
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }""")

        # Moving the board by one row while a finger is down must not select a different cell.
        page.evaluate("""() => {
            const half = session.boardSize / 2;
            const [x, y] = boardPoint(0.5 - half, 2.5 - half);
            const rowHeight = boardPoint(0.5 - half, 3.5 - half)[1] - y;
            const canvas = document.querySelector('#canvas-container canvas');
            const touch = {pointerId: 7, pointerType: 'touch', isPrimary: true,
                bubbles: true, clientX: x, clientY: y};
            canvas.dispatchEvent(new PointerEvent('pointerdown', touch));
            setVisibleArea({width: 380, height: 420, pageLeft: 11, pageTop: 56 + rowHeight}, 'scroll');
            canvas.dispatchEvent(new PointerEvent('pointerup', touch));
        }""")
        assert page.evaluate("session.gameState === STATE.PLAYING")
        assert page.evaluate(STATE)["moveIndex"] == 0

        # The projected top row must respond to a touch after the visible area moves.
        page.touchscreen.tap(*page.evaluate("boardPoint(0.5 - session.boardSize / 2, 0.5 - session.boardSize / 2)"))
        wait_board(page, 1)
        assert page.evaluate(STATE)["history"][0] == {"r": 0, "c": 0, "p": 1}

        page.evaluate("setVisibleArea(null)")
        page.set_viewport_size({"width": 874, "height": 402})
        page.wait_for_function("document.querySelector('#canvas-container canvas').clientWidth === 874")
        page.wait_for_function(BOARD_FITS, timeout=5000)
        # The browser toolbar reduces only the visible height. Both notices use the sidebar.
        page.evaluate("""() => {
            setVisibleArea({width: 830, height: 245, pageLeft: 14, pageTop: 36});
            document.querySelector('#onlineConnectionNote').classList.add('visible');
            document.querySelector('#reconnectPanel').hidden = false;
            document.querySelector('#reconnectSeconds').textContent = '残り58秒';
        }""")
        page.wait_for_function(BOARD_FITS, timeout=5000)
        page.wait_for_function("""() => {
            const n = session.boardSize;
            const i = (n / 2 - 1) * (n + 1);
            const labels = document.querySelectorAll('.cell-label');
            const a = labels[i].getBoundingClientRect(), b = labels[i+1].getBoundingClientRect();
            return a.width > 0 && a.right < b.left &&
                boardPoint(n/2, 0)[0] - boardPoint(-n/2, 0)[0] > 100;
        }""")
        page.evaluate("""() => {
            document.querySelector('#reconnectPanel').hidden = true;
            document.querySelector('#onlineConnectionNote').classList.remove('visible');
        }""")
        corner = "session.boardSize / 2 - 0.5"
        page.touchscreen.tap(*page.evaluate(f"boardPoint({corner}, {corner})"))
        wait_board(page, 2)
        assert page.evaluate(STATE)["history"][1] == {"r": size - 1, "c": size - 1, "p": 0}
        page.set_viewport_size({"width": 402, "height": 700})
        page.evaluate("setVisibleArea({width: 380, height: 340, pageLeft: 10, pageTop: 12})")
        page.locator('#pauseBtn').tap()
        box = page.locator('#pauseModal .modal-box').bounding_box()
        assert 12 <= box["y"] and box["y"] + box["height"] <= 352, box
        page.locator('#resumeBtn').tap()
        page.wait_for_function(BOARD_FITS)
    context.close()
