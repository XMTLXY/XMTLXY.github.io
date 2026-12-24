/*
 * snow.js - "let it snow" for Christmas. An optional extra: nothing else on
 * the site uses this file, and the page works the same without it.
 *
 * TO REMOVE IT AFTER CHRISTMAS
 *   1. In index.html, delete the lines from "CHRISTMAS SNOW" to
 *      "/CHRISTMAS SNOW" (just above </body>). The snow and its nav bar
 *      button are now gone.
 *   2. Optional tidy-up: move js\snow.js, images\snow-v3.png and
 *      images\snow-v3.gif out of the site, or keep them for next year.
 * Or do nothing: it only runs between START and END below.
 *
 * TO TEST IT OUT OF SEASON: open index.html?snow=1
 *
 * What it does: snow falls BEHIND the page, in the grey backdrop, and piles up
 * along the bottom of the window around a snowman. Press on the snow to scoop
 * up a snowball, roll it through the snow to make it bigger, and throw it; the
 * pile slowly grows back. A snowflake
 * button at the right end of the nav bar turns it on and off, remembered for
 * 60 days in a cookie called "snow".
 *
 * Phones have no backdrop beside the page, so there is no snow (or button).
 * Plain ES3 (like clock.js) so it runs in old browsers. The pile is a canvas,
 * or a row of thin divs in IE8 and older, which have no canvas.
 */
(function () {
    /* ---- settings ------------------------------------------------------- */
    var START = [12, 1];        /* first day: month, day */
    var END = [1, 5];           /* last day:  month, day */
    var FLAKES = 70;            /* how many are falling at once */
    var FLAKES_OLD_IE = 36;
    var SPEED = 1;              /* 2 = twice as fast, 0.5 = half */
    var PILE_START = 16;        /* depth of the snow when the page opens, px */
    var PILE_MAX = 64;          /* it stops growing at this depth */
    var BALL_MAX = 36;          /* biggest snowball, radius in px (36 is the biggest drawn) */
    var IMAGE = 'images/snow-v3';   /* .png, or .gif in IE6 */
    /* --------------------------------------------------------------------- */

    var PAGE = 960;             /* width of the page itself (style.css #page) */
    var PILE_BOX = 110;         /* height of the strip the pile is drawn in */
    /* the image: button on, button off, 3 flakes; snowman; then a row of
       snowballs, radius 6, 8, 10 ... 36 */
    var DOT = 10, DOT_X = 68;
    var BALL = 76, BALL_Y = 106;
    var MAN_W = 56, MAN_H = 72, MAN_Y = 34;

    var d = document;
    var root = d.documentElement;
    var body = d.body;
    if (!body || !d.getElementById || !inSeason() || asks('(max-device-width: 767px)')) {
        return;
    }

    var oldEvents = !d.addEventListener;                            /* IE8 and older */
    var ie6 = oldEvents && typeof body.style.maxHeight === 'undefined';
    var hasCanvas = !!d.createElement('canvas').getContext;
    var useTransform = typeof body.style.transform !== 'undefined';
    var raf = window.requestAnimationFrame;
    var COL = hasCanvas ? 4 : 8;                    /* width of one pile column */

    var box, pileBox, pen, man, button;             /* elements */
    var flakes = [], bits = [], balls = [], cols = [], depth = [];
    var held = null;                                /* the snowball being dragged */
    var mouse = { x: 0, y: 0, t: 0 };
    var running = false, dirty = true;
    var viewW = 0, viewH = 0, side = 0, manX = 0, last = 0, resizeTimer = 0;

    function inSeason() {
        if (/[?&]snow=1(&|$)/.test(window.location.search)) {
            return true;
        }
        var now = new Date();
        var today = (now.getMonth() + 1) * 100 + now.getDate();
        var from = START[0] * 100 + START[1];
        var to = END[0] * 100 + END[1];
        return from <= to ? (today >= from && today <= to) : (today >= from || today <= to);
    }

    function asks(query) {
        return !!(window.matchMedia && window.matchMedia(query).matches);
    }

    function listen(name, fn) {
        if (oldEvents) {
            d.attachEvent('on' + name, function () { return fn(window.event); });
        } else {
            d.addEventListener(name, fn, false);
        }
    }

    function limit(n, lo, hi) {
        return n < lo ? lo : (n > hi ? hi : n);
    }

    /* an empty box showing one part of the image */
    function sprite(w, h, x, y) {
        var el = d.createElement('div');
        var s = el.style;
        s.position = 'absolute';
        s.left = s.top = '0';
        s.width = w + 'px';
        s.height = h + 'px';
        s.overflow = 'hidden';
        s.fontSize = s.lineHeight = '0';
        s.background = 'url(' + IMAGE + (ie6 ? '.gif' : '.png') + ') no-repeat ' + (-x) + 'px ' + (-y) + 'px';
        return el;
    }

    function place(el, x, y) {
        if (useTransform) {
            el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
        } else {
            el.style.left = Math.round(x) + 'px';
            el.style.top = Math.round(y) + 'px';
        }
    }

    /* ---- the pile: depth[] holds one number per column -------------------- */
    function colAt(x) {
        return limit(Math.floor(x / COL), 0, depth.length - 1);
    }

    function addSnow(x, area) {
        var c = colAt(x);
        if (depth[c] < PILE_MAX) {
            depth[c] += area / COL;
            dirty = true;
        }
    }

    /* steep snow slides down to its neighbours */
    function settle() {
        var steep = COL * 0.7;
        for (var i = 1; i < depth.length; i++) {
            var gap = depth[i] - depth[i - 1];
            var extra = Math.abs(gap) - steep;
            if (extra > 0.05) {
                extra = gap > 0 ? extra * 0.25 : -extra * 0.25;
                depth[i] -= extra;
                depth[i - 1] += extra;
                dirty = true;
            }
        }
    }

    function drawPile() {
        var i, h;
        dirty = false;
        if (pen) {
            var end = (depth.length - 1) * COL;
            pen.clearRect(0, 0, viewW, PILE_BOX);
            pen.beginPath();
            pen.moveTo(-4, PILE_BOX + 4);
            pen.lineTo(-4, PILE_BOX - depth[0]);
            for (i = 0; i < depth.length - 1; i++) {
                h = PILE_BOX - depth[i];
                pen.quadraticCurveTo(i * COL, h, (i + 0.5) * COL, (h + PILE_BOX - depth[i + 1]) / 2);
            }
            pen.lineTo(Math.max(end, viewW) + 4, PILE_BOX - depth[i]);
            pen.lineTo(Math.max(end, viewW) + 4, PILE_BOX + 4);
            pen.closePath();
            pen.fill();
            pen.stroke();
        } else {
            for (i = 0; i < cols.length; i++) {
                h = Math.max(1, Math.round(depth[i]));
                if (cols[i].h !== h) {
                    cols[i].h = h;
                    cols[i].el.style.height = h + 'px';
                    cols[i].el.style.top = (PILE_BOX - h) + 'px';
                }
            }
        }
        if (man) {
            place(man, manX, viewH - depth[colAt(manX + MAN_W / 2)] - MAN_H + 7);
        }
    }

    /* ---- falling snow ----------------------------------------------------- */
    /* most of it falls beside the page, where it can be seen */
    function toTop(f) {
        var x = Math.random() * (side + 12);
        f.x = f.right ? viewW - x : x;
        f.y = -DOT;
        f.vx = 0;
        f.vy = f.fall;
    }

    function fall(f, k) {
        f.sway += 0.02 * k;
        f.vx += (Math.sin(f.sway) * 0.4 - f.vx) * 0.03 * k;
        f.vy += (f.fall - f.vy) * 0.03 * k;
        f.x += f.vx * k;
        f.y += f.vy * k;
        if (f.y > viewH - depth[colAt(f.x)]) {
            addSnow(f.x, 8);
            /* keep the part behind the page level with the sides: it shows
               under the footer, where the page fades out */
            if (side > 0) {
                addSnow(side + Math.random() * PAGE, 8 * PAGE / (side * 2));
            }
            toTop(f);
        }
        place(f.el, f.x - DOT / 2, f.y - DOT / 2);
    }

    /* ---- snowballs -------------------------------------------------------- */
    /* take the snow a ball of radius r touches at a point: whatever it
       overlaps of the pile, and any flakes it meets in the air */
    function scoop(x, y, r, most) {
        var got = 0, i, dx, dy;
        for (i = colAt(x - r); i <= colAt(x + r); i++) {
            dx = i * COL - x;
            if (dx * dx < r * r) {
                /* down to the bottom of the ball, but leave a dusting */
                dy = Math.max(3, viewH - y - Math.sqrt(r * r - dx * dx));
                dy = Math.min(depth[i] - dy, (most - got) / COL);
                if (dy > 0) {
                    depth[i] -= dy;
                    got += dy * COL;
                    dirty = true;
                }
            }
        }
        for (i = 0; i < flakes.length && got < most; i++) {
            dx = flakes[i].x - x;
            dy = flakes[i].y - y;
            if (dx * dx + dy * dy < (r + 4) * (r + 4)) {
                got += 30;
                toTop(flakes[i]);
            }
        }
        return got;
    }

    /* roll the held ball to the mouse, a few px at a time so a fast mouse
       doesn't jump over any snow; it grows by what it picks up */
    function roll() {
        var b = held, most = 3.14 * BALL_MAX * BALL_MAX;
        var toX = limit(mouse.x, 0, viewW), toY = limit(mouse.y, 0, viewH);
        var fromX = b.x, fromY = b.y;
        var n = Math.max(1, Math.ceil(Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY)) / 6));
        for (var i = 1; i <= n; i++) {
            b.x = fromX + (toX - fromX) * i / n;
            b.y = Math.min(fromY + (toY - fromY) * i / n, viewH - b.r);
            if (b.area < most) {
                b.area += scoop(b.x, b.y, b.r, most - b.area);
                size(b);
            }
        }
        b.y = Math.min(b.y, viewH - b.r);       /* it rests on the ground */
        place(b.el, b.x - BALL / 2, b.y - BALL / 2);
    }

    function size(b) {
        b.r = limit(Math.sqrt(b.area / 3.14), 6, BALL_MAX);
        var kind = limit(Math.round((b.r - 6) / 2), 0, 15);
        if (b.kind !== kind) {
            b.kind = kind;
            b.el.style.backgroundPosition = (-kind * BALL) + 'px ' + (-BALL_Y) + 'px';
        }
    }

    function newBall(area, x, y) {
        var b = null;
        for (var i = 0; i < balls.length; i++) {
            if (!balls[i].on) { b = balls[i]; }
        }
        if (!b) {
            b = { el: sprite(BALL, BALL, 0, BALL_Y) };
            box.appendChild(b.el);
            balls.push(b);
        }
        b.on = true;
        b.area = area;
        b.x = x;
        b.y = y;
        b.vx = b.vy = 0;
        b.el.style.display = 'block';
        size(b);
        place(b.el, x - BALL / 2, y - BALL / 2);
        return b;
    }

    function fly(b, k) {
        b.vy += 0.35 * k;
        b.x += b.vx * k;
        b.y += b.vy * k;
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.4; }
        if (b.x > viewW - b.r) { b.x = viewW - b.r; b.vx = -Math.abs(b.vx) * 0.4; }
        if (b.y > viewH - depth[colAt(b.x)] - b.r * 0.5) {
            burst(b);
        } else {
            place(b.el, b.x - BALL / 2, b.y - BALL / 2);
        }
    }

    function burst(b) {
        /* a bigger ball leaves a wider heap, highest in the middle */
        var i, x, far, wide = Math.max(24, b.r * 3), n = Math.ceil(wide * 2 / COL);
        b.on = false;
        b.el.style.display = 'none';
        for (i = 0; i < n; i++) {
            far = (i + 0.5) / n * 2 - 1;
            x = Math.abs(b.x + far * wide);
            addSnow(x > viewW ? 2 * viewW - x : x, b.area / n * 1.5 * (1 - far * far));
        }
        for (i = 0; i < bits.length; i++) {
            var p = bits[i];
            p.on = true;
            p.x = b.x;
            p.y = viewH - depth[colAt(b.x)] - 6;
            p.vx = (Math.random() - 0.5) * 5 + b.vx * 0.2;
            p.vy = -1 - Math.random() * 3.5;
            p.el.style.display = 'block';
        }
    }

    function flyBit(p, k) {
        p.vy += 0.25 * k;
        p.x += p.vx * k;
        p.y += p.vy * k;
        if (p.y > viewH - depth[colAt(p.x)]) {
            p.on = false;
            p.el.style.display = 'none';
        } else {
            place(p.el, p.x - DOT / 2, p.y - DOT / 2);
        }
    }

    /* ---- one step --------------------------------------------------------- */
    function tick() {
        if (!running) {
            return;
        }
        var now = new Date().getTime(), i;
        var k = limit((now - last) / 16.7, 0, 4);       /* 1 = one frame at 60 a second */
        last = now;
        if (ie6) {      /* IE6 can't fix things to the window */
            box.style.top = root.scrollTop + 'px';
        }
        for (i = 0; i < flakes.length; i++) { fall(flakes[i], k); }
        for (i = 0; i < balls.length; i++) { if (balls[i].on && balls[i] !== held) { fly(balls[i], k); } }
        for (i = 0; i < bits.length; i++) { if (bits[i].on) { flyBit(bits[i], k); } }
        settle();
        if (dirty) {
            drawPile();
        }
        if (raf) {
            raf(tick);
        } else {
            window.setTimeout(tick, 40);
        }
    }

    /* ---- mouse ------------------------------------------------------------ */
    /* the page itself, its links and its text always win over the snow */
    function onPage(e) {
        for (var n = e.target || e.srcElement; n && n !== d; n = n.parentNode) {
            if (n.id === 'page' || /^(A|P)$/i.test(n.nodeName)) {
                return true;
            }
        }
        return false;
    }

    function stop(e) {
        if (e.preventDefault) { e.preventDefault(); }
        e.returnValue = false;
        return false;
    }

    function noSelect() { return false; }

    function press(e) {
        if (!running || (oldEvents ? e.button !== 1 : e.button !== 0) || onPage(e) || e.clientX >= viewW) {
            return;
        }
        /* a small handful to start with: roll it to make it bigger */
        var area = scoop(e.clientX, e.clientY, 20, 150);
        if (area < 20) {
            return;
        }
        held = newBall(area, e.clientX, e.clientY);
        mouse.x = e.clientX;
        mouse.y = e.clientY;
        mouse.t = new Date().getTime();
        if (oldEvents) { d.onselectstart = noSelect; }
        return stop(e);
    }

    function drop() {
        if (!held) {
            return;
        }
        if (new Date().getTime() - mouse.t > 100) {     /* held still: just let go */
            held.vx = held.vy = 0;
        }
        held = null;
        if (oldEvents) { d.onselectstart = null; }
    }

    function move(e) {
        if (!running) {
            return;
        }
        var now = new Date().getTime();
        var frames = Math.max(1, (now - mouse.t) / 16.7);
        var dx = (e.clientX - mouse.x) / frames, dy = (e.clientY - mouse.y) / frames;
        mouse.x = e.clientX;
        mouse.y = e.clientY;
        mouse.t = now;

        /* the button was let go outside the window */
        if (held && (oldEvents ? e.button === 0 : e.buttons === 0)) {
            drop();
        }
        if (held) {
            held.vx = limit(held.vx * 0.5 + dx * 0.5, -18, 18);
            held.vy = limit(held.vy * 0.5 + dy * 0.5, -18, 18);
            roll();
            return stop(e);
        }

        /* a fast mouse blows nearby snow along with it */
        dx = limit(dx, -40, 40);
        dy = limit(dy, -40, 40);
        if (dx * dx + dy * dy > 64) {
            for (var i = 0; i < flakes.length; i++) {
                var f = flakes[i];
                var ax = f.x - mouse.x, ay = f.y - mouse.y;
                var near = 1 - Math.sqrt(ax * ax + ay * ay) / 90;
                if (near > 0) {
                    f.vx = limit(f.vx + dx * 0.12 * near, -6, 6);
                    f.vy = limit(f.vy + dy * 0.12 * near, -6, 6);
                }
            }
        }
        body.style.cursor = mouse.y > viewH - depth[colAt(mouse.x)] - 8 && !onPage(e) ? 'move' : '';
    }

    /* ---- on and off ------------------------------------------------------- */
    function build() {
        var i, el, s;
        viewW = root.clientWidth || body.clientWidth;
        viewH = root.clientHeight || body.clientHeight;
        side = Math.max(0, Math.floor((viewW - PAGE) / 2));

        /* everything sits in one box behind the page */
        box = d.createElement('div');
        box.id = 'snow';
        s = box.style;
        s.position = ie6 ? 'absolute' : 'fixed';
        s.left = s.top = '0';
        s.width = viewW + 'px';
        s.height = viewH + 'px';
        s.overflow = 'hidden';
        s.zIndex = -1;

        man = null;
        if (side >= 100) {
            manX = viewW - side + Math.round((side - 22 - MAN_W) / 2) + 22;
            man = sprite(MAN_W, MAN_H, 0, MAN_Y);
            box.appendChild(man);
        }

        for (i = 0; i * COL < viewW; i++) {
            depth[i] = PILE_START + Math.sin(i * COL / 47) * 4 + Math.sin(i * COL / 19 + 2) * 2;
        }
        pen = null;
        if (hasCanvas) {
            var dpr = window.devicePixelRatio || 1;
            pileBox = d.createElement('canvas');
            pileBox.width = Math.round(viewW * dpr);
            pileBox.height = Math.round(PILE_BOX * dpr);
            pen = pileBox.getContext('2d');
            pen.scale(dpr, dpr);
            pen.fillStyle = '#ffffff';
            pen.strokeStyle = '#b4c5da';
            pen.lineWidth = 1;
        } else {
            pileBox = d.createElement('div');
            for (i = 0; i < depth.length; i++) {
                el = d.createElement('div');
                s = el.style;
                s.position = 'absolute';
                s.left = (i * COL) + 'px';
                s.width = COL + 'px';
                s.overflow = 'hidden';
                s.fontSize = s.lineHeight = '0';
                s.background = '#fff';
                s.borderTop = '1px solid #b4c5da';
                pileBox.appendChild(el);
                cols[i] = { el: el, h: -1 };
            }
        }
        s = pileBox.style;
        s.position = 'absolute';
        s.left = '0';
        s.top = (viewH - PILE_BOX) + 'px';
        s.width = viewW + 'px';
        s.height = PILE_BOX + 'px';
        box.appendChild(pileBox);

        for (i = 0; i < (oldEvents ? FLAKES_OLD_IE : FLAKES); i++) {
            var kind = i % 3;
            var f = { el: sprite(DOT, DOT, DOT_X + kind * DOT, 0), right: i % 2 === 1,
                      fall: (0.7 + kind * 0.35 + Math.random() * 0.4) * SPEED, sway: Math.random() * 6.3 };
            toTop(f);
            f.y = Math.random() * (viewH - PILE_BOX);
            place(f.el, f.x, f.y);
            box.appendChild(f.el);
            flakes.push(f);
        }
        for (i = 0; i < 8; i++) {
            el = sprite(DOT, DOT, DOT_X + (i % 3) * DOT, 0);
            el.style.display = 'none';
            box.appendChild(el);
            bits.push({ el: el, on: false });
        }
        drawPile();
        body.insertBefore(box, body.firstChild);
    }

    function start() {
        if (running) {
            return;
        }
        build();
        running = true;
        last = new Date().getTime();
        tick();
    }

    function finish() {
        if (!running) {
            return;
        }
        drop();
        running = false;
        body.style.cursor = '';
        body.removeChild(box);
        flakes = [];
        bits = [];
        balls = [];
        cols = [];
        depth = [];
    }

    /* the window changed size: start again to fit it, once it has settled */
    function resized() {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(function () {
            var w = root.clientWidth || body.clientWidth, h = root.clientHeight || body.clientHeight;
            if (running && (w !== viewW || h !== viewH)) {
                running = true;
                finish();
                start();
            }
        }, 250);
    }

    /* ---- the nav bar button ----------------------------------------------- */
    function showState() {
        var words = running ? 'Turn the snow off' : 'Turn the snow on';
        button.title = words;
        button.setAttribute('aria-label', words);
        button.firstChild.style.backgroundPosition = running ? '0 0' : '-34px 0';
    }

    function addButton() {
        var nav = d.getElementById('nav');
        var list = nav ? nav.getElementsByTagName('ul')[0] : null;
        if (!list) {
            return;
        }
        var li = d.createElement('li');
        li.style.styleFloat = li.style.cssFloat = 'right';
        li.style.display = 'inline';            /* IE6 doubles the margin without it */
        li.style.marginRight = '10px';
        button = d.createElement('a');
        button.className = 'top';               /* same hover shine as the other tabs */
        button.id = 'snow-button';
        button.href = '#';
        button.style.width = '34px';
        button.style.padding = '0';
        var icon = sprite(34, 34, 0, 0);
        icon.style.position = 'static';
        icon.style.cursor = 'pointer';
        button.appendChild(icon);
        button.onclick = function () {
            if (running) { finish(); } else { start(); }
            var until = new Date();
            until.setTime(until.getTime() + 60 * 24 * 3600 * 1000);
            d.cookie = 'snow=' + (running ? 'on' : 'off') + '; expires=' + until.toGMTString() + '; path=/';
            showState();
            return false;
        };
        li.appendChild(button);
        list.appendChild(li);
    }

    if (ie6) {      /* stops IE6 asking for the image again on every move */
        try { d.execCommand('BackgroundImageCache', false, true); } catch (e) {}
    }

    addButton();
    var saved = /(^|; )snow=(on|off)/.exec(d.cookie);
    if (saved ? saved[2] === 'on' : !asks('(prefers-reduced-motion: reduce)')) {
        start();
    }
    if (button) {
        showState();
    }

    listen('mousedown', press);
    listen('mousemove', move);
    listen('mouseup', drop);
    if (oldEvents) {
        window.attachEvent('onresize', resized);
    } else {
        window.addEventListener('resize', resized, false);
    }
})();
