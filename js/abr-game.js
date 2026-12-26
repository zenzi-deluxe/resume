/* Drawing and controls for "Beat the Buffer". The rules are in abr-sim.js. */
(function () {
  const Sim = window.AbrSim;
  const dialog = document.getElementById("abrGame");
  const $ = id => document.getElementById(id);
  const canvas = $("abrCanvas");

  const SCENE_SCALE = [0.13, 0.24, 0.42, 0.7, 1]; // picture resolution per rung
  const VIEW_SECONDS = 6.5; // seconds of video across the canvas
  const PLAYER_X = 0.26;
  const EVENT_SECONDS = 2.2;
  const REJECT_SECONDS = 0.6; // fade-out of the futures that did not happen

  const frames = Array.from({ length: 6 }, (_, i) => {
    const img = new Image();
    img.src = `assets/img/minigame/walkRight/${i}.png`;
    return img;
  });

  /* ---------- Drawing ---------- */

  // Draws rounds on one canvas. The game and the preview on the page each have a view.
  function createView(canvas) {
    const ctx = canvas.getContext("2d");
    const scene = document.createElement("canvas"); // drawn small, then enlarged: this makes the blocky picture
    const sctx = scene.getContext("2d");
    let W = 0, H = 0, dpr = 1;
    let trace, player, bot, playerLane, botLane; // the round being drawn

    const laneY = level => H * 0.87 - (level / Sim.TOP) * H * 0.7;
    const pxPerSecond = () => W / VIEW_SECONDS;

    function resize() {
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    function rungAt(clientY) {
      const y = clientY - canvas.getBoundingClientRect().top;
      let nearest = 0;
      for (let i = 1; i <= Sim.TOP; i++)
        if (Math.abs(laneY(i) - y) < Math.abs(laneY(nearest) - y)) nearest = i;
      return nearest;
    }

    function hills(baseline, height, speed, color) {
      const offset = player.t * speed;
      sctx.fillStyle = color;
      sctx.beginPath();
      sctx.moveTo(0, H);
      for (let x = 0; x <= W + 8; x += 8) {
        const u = (x + offset) / 90;
        sctx.lineTo(x, baseline - height * (0.5 + 0.3 * Math.sin(u) + 0.2 * Math.sin(u * 2.3 + 1)));
      }
      sctx.lineTo(W, H);
      sctx.fill();
    }

    function drawScene() {
      const scale = SCENE_SCALE[player.rung] * (player.rung === Sim.TOP ? dpr : 1);
      scene.width = Math.max(1, Math.round(W * scale));
      scene.height = Math.max(1, Math.round(H * scale));
      sctx.setTransform(scene.width / W, 0, 0, scene.height / H, 0, 0);

      const sky = sctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, "#2b2147");
      sky.addColorStop(0.55, "#a8476a");
      sky.addColorStop(1, "#f3a35c");
      sctx.fillStyle = sky;
      sctx.fillRect(0, 0, W, H);

      sctx.fillStyle = "#ffe0a3";
      sctx.beginPath();
      sctx.arc(W * 0.78, H * 0.42, H * 0.11, 0, Math.PI * 2);
      sctx.fill();

      sctx.fillStyle = "rgba(255,255,255,0.8)";
      for (let i = 0; i < 26; i++) {
        const x = (((i * 137.5 - player.t * 4) % W) + W) % W;
        sctx.fillRect(x, (i * 53) % (H * 0.36), 1.6, 1.6);
      }

      hills(H * 0.8, H * 0.32, 14, "#6d3560");
      hills(H * 0.92, H * 0.26, 34, "#43264f");

      // Lit windows show the most detail, so they are the first thing a low rung loses.
      const step = 74;
      const shift = (player.t * 60) % step;
      const first = Math.floor((player.t * 60) / step);
      for (let i = 0; i * step - shift < W; i++) {
        const n = first + i;
        const height = H * (0.12 + 0.13 * Math.abs(Math.sin(n * 12.9)));
        const x = i * step - shift;
        sctx.fillStyle = "#24182f";
        sctx.fillRect(x, H - height, 46, height);
        sctx.fillStyle = "#ffcf70";
        for (let wy = H - height + 7; wy < H - 6; wy += 11)
          for (let wx = 0; wx < 4; wx++)
            if (Math.sin(n * 7 + wx * 3 + Math.round(wy)) > -0.2) sctx.fillRect(x + 6 + wx * 10, wy, 4, 5);
      }

      const size = Math.max(1.5, H / 175);
      const img = frames[Math.floor(player.t * 9) % frames.length];
      if (img.complete && img.naturalWidth) {
        sctx.imageSmoothingEnabled = false;
        const w = img.width * size, h = img.height * size;
        sctx.drawImage(img, W * PLAYER_X - w / 2, laneY(playerLane) - h, w, h);
      }

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(scene, 0, 0, W, H);
    }

    const timeToX = t => W * PLAYER_X + (t - player.t) * pxPerSecond();

    // A network line from one moment to another.
    function networkPath(from, to, level) {
      const path = new Path2D();
      const step = 4 / pxPerSecond();
      path.moveTo(timeToX(from), laneY(level(from)));
      for (let t = from + step; t < to; t += step) path.lineTo(timeToX(t), laneY(level(t)));
      path.lineTo(timeToX(to), laneY(level(to)));
      return path;
    }

    // The measured network and the lanes stay sharp, so the game is playable at 240p.
    function drawNetwork() {
      const curve = networkPath(player.t - PLAYER_X * VIEW_SECONDS, player.t, t => Sim.levelAt(trace, Math.max(0, t)));
      const area = new Path2D(curve);
      area.lineTo(W * PLAYER_X, H);
      area.lineTo(0, H);
      ctx.fillStyle = "rgba(72, 219, 200, 0.2)";
      ctx.fill(area);
      ctx.lineJoin = "round";
      drawFutures();
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(20, 12, 30, 0.55)";
      ctx.stroke(curve);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#5ff0dc";
      ctx.stroke(curve);

      ctx.font = "800 12px Muli, sans-serif";
      ctx.textBaseline = "bottom";
      Sim.RUNGS.forEach((rung, i) => {
        const active = i === player.rung;
        const y = laneY(i);
        ctx.fillStyle = active ? "#fff" : "rgba(255,255,255,0.35)";
        ctx.fillRect(0, y, W, active ? 2 : 1);
        ctx.fillStyle = active ? "#fff" : "rgba(255,255,255,0.75)";
        ctx.fillText(rung.name, 8, y - 3);
      });
    }

    // A likely future is thick and bright, an unlikely one is thin and faint.
    function strokeFuture(path, chance, fade) {
      ctx.strokeStyle = "#5ff0dc";
      ctx.globalAlpha = fade * (0.08 + 0.22 * chance);
      ctx.lineWidth = 6 + 26 * chance;
      ctx.stroke(path);
      ctx.globalAlpha = fade * (0.35 + 0.65 * chance);
      ctx.lineWidth = 1 + 4 * chance;
      ctx.stroke(path);
      ctx.globalAlpha = 1;
    }

    function drawOption(i, option, from, fade) {
      const end = Math.min(
        i + 1 < trace.length ? trace[i + 1].start : Sim.DURATION,
        player.t + (1 - PLAYER_X) * VIEW_SECONDS
      );
      if (end <= from) return;
      const level = t => Sim.levelIfAt(trace, i, option.level, t);
      strokeFuture(networkPath(from, end, level), option.chance, fade);

      const labelT = trace[i].start + 1.5;
      if (labelT > end || labelT < player.t + 0.3) return;
      const icon = option.text ? `${option.text.split(" ")[0]} ` : "";
      ctx.globalAlpha = fade;
      ctx.font = "800 14px Muli, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(20, 12, 30, 0.8)";
      ctx.fillStyle = "#fff";
      const text = `${icon}${Math.round(option.chance * 100)}%`;
      const x = Math.min(timeToX(labelT), W - 30);
      const y = laneY(level(labelT)) - 9;
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
      ctx.textAlign = "start";
      ctx.globalAlpha = 1;
    }

    // Shows the possible outcomes of the next change only. Later changes stay unknown.
    function drawFutures() {
      const now = Sim.sectionIndexAt(trace, player.t);
      const next = now + 1;
      const viewEnd = player.t + (1 - PLAYER_X) * VIEW_SECONDS;
      const steadyEnd = Math.min(next < trace.length ? trace[next].start : Sim.DURATION, viewEnd);
      if (steadyEnd > player.t)
        strokeFuture(networkPath(player.t, steadyEnd, t => Sim.levelAt(trace, t)), 0.7, 1);

      const sinceChange = player.t - trace[now].start;
      if (sinceChange < REJECT_SECONDS)
        for (const option of trace[now].options)
          if (option !== trace[now].chosen) drawOption(now, option, player.t, 1 - sinceChange / REJECT_SECONDS);

      if (next < trace.length)
        for (const option of trace[next].options) drawOption(next, option, trace[next].start, 1);
    }

    function drawBot() {
      ctx.globalAlpha = 0.75;
      ctx.font = `${Math.round(H / 13)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("🤖", W * PLAYER_X - H * 0.13, laneY(botLane));
      ctx.textAlign = "start";
      ctx.globalAlpha = 1;
    }

    function drawStall() {
      ctx.fillStyle = "rgba(15, 8, 24, 0.6)";
      ctx.fillRect(0, 0, W, H);
      const angle = player.stall * -7;
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#fff";
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, 24, angle, angle + 4.4);
      ctx.stroke();
      ctx.lineCap = "butt";
      ctx.fillStyle = "#fff";
      ctx.font = "800 15px Muli, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`Buffering… −${Sim.STALL_COST}`, W / 2, H / 2 + 58);
      ctx.textAlign = "start";
    }

    function draw(round) {
      if (!W) return;
      ({ trace, player, bot, playerLane, botLane } = round);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawScene();
      drawNetwork();
      if (bot) drawBot();
      if (player.stall > 0) drawStall();
    }

    return { resize, draw, rungAt };
  }

  /* ---------- Rounds ---------- */

  function createRound() {
    const trace = Sim.createTrace(Sim.createRng(Math.floor(Math.random() * 2 ** 32)));
    const player = Sim.createPlayer();
    // The lanes are eased positions.
    return { trace, player, bot: Sim.runAlgorithm(trace), playerLane: player.rung, botLane: player.rung };
  }

  function advance(round, dt) {
    Sim.step(round.player, round.trace, dt);
    const ease = 1 - Math.exp(-14 * dt);
    round.playerLane += (round.player.rung - round.playerLane) * ease;
    if (round.bot) round.botLane += (round.bot.at(round.player.t).rung - round.botLane) * ease;
  }

  // The first frame can be older than the last time. The cap pauses a round while the tab is hidden.
  const frameSeconds = (now, last) => Math.min(Math.max(now - last, 0) / 1000, 0.05);

  /* ---------- Game ---------- */

  const gameView = createView(canvas);
  let round;
  let running = false;
  let lastTime = 0;

  function start() {
    round = createRound();
    $("abrIntro").hidden = true;
    $("abrResult").hidden = true;
    running = true;
    canvas.focus();
    lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  function loop(now) {
    if (!running) return;
    advance(round, frameSeconds(now, lastTime));
    lastTime = now;
    gameView.draw(round);
    updateHud();
    if (round.player.t >= Sim.DURATION) finish();
    else requestAnimationFrame(loop);
  }

  function updateHud() {
    const { trace, player, bot } = round;
    $("abrScore").textContent = Math.round(player.score);
    $("abrBotScore").textContent = Math.round(bot.at(player.t).score);
    const fill = $("abrBufferFill");
    fill.style.width = `${(player.buffer / Sim.MAX_BUFFER) * 100}%`;
    fill.classList.toggle("low", player.buffer < 2.5);
    $("abrBufferText").textContent = `${player.buffer.toFixed(1)} s`;
    $("abrProgress").style.width = `${Math.min(1, player.t / Sim.DURATION) * 100}%`;

    const event = trace.find(s => s.text && player.t >= s.start && player.t < s.start + EVENT_SECONDS);
    $("abrEvent").hidden = !event;
    if (event) $("abrEvent").textContent = event.text;
  }

  /* ---------- Result ---------- */

  function finish() {
    const { player, bot } = round;
    running = false;
    $("abrEvent").hidden = true;
    const mine = Math.round(player.score);
    const theirs = Math.round(bot.final.score);
    const average = Sim.RUNGS[Math.round(player.rungSeconds / Sim.DURATION)].name;

    let title = "The algorithm wins 🤖";
    let hint = "Play the odds: keep some buffer in case the unlikely drop happens, and spend it when the network is good.";
    if (mine > theirs) {
      title = "You beat the algorithm! 🎉";
      hint = "You handled an uncertain network better than a simple buffer-based player.";
    } else if (mine === theirs) {
      title = "It's a tie 🤝";
    } else if (player.stalls > 1) {
      hint = "The stalls cost you. Move down before the buffer is empty.";
    } else if (player.switches > 25) {
      hint = "Viewers notice every quality change. Try to switch less often.";
    }
    $("abrResultTitle").textContent = title;
    $("abrResultHint").textContent = hint;
    $("abrFinalMine").textContent = mine;
    $("abrFinalBot").textContent = theirs;
    $("abrStats").textContent =
      `Average quality: ${average} · Stalls: ${player.stalls} · Quality changes: ${player.switches}`;
    $("abrResult").hidden = false;
    $("abrAgain").focus();
  }

  /* ---------- Controls ---------- */

  function open() {
    stopPreview();
    dialog.showModal();
    round = createRound();
    $("abrIntro").hidden = false;
    $("abrResult").hidden = true;
    updateHud();
    gameView.resize();
    gameView.draw(round);
    $("abrStart").focus();
  }

  $("abrStart").addEventListener("click", start);
  $("abrAgain").addEventListener("click", start);
  $("abrClose").addEventListener("click", () => dialog.close());
  $("abrResearch").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    running = false;
    startPreview();
  });

  dialog.addEventListener("keydown", e => {
    const change = { ArrowUp: 1, w: 1, ArrowDown: -1, s: -1 }[e.key];
    if (!change || !running) return;
    e.preventDefault();
    Sim.setRung(round.player, round.player.rung + change);
  });

  // Tap or click: move to the lane at that height.
  canvas.addEventListener("pointerdown", e => {
    if (running) Sim.setRung(round.player, gameView.rungAt(e.clientY));
  });

  /* ---------- Preview on the page ---------- */

  // Plays by itself, follows the mouse, and opens the game on click.
  const previewButton = $("abrOpen");
  const previewView = createView($("abrPreview"));
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let preview, autopilot;
  let previewFrame = 0;
  let previewTime = 0;
  let previewVisible = false;
  let hoverRung = null;

  function newPreview() {
    preview = createRound();
    autopilot = preview.bot;
    preview.bot = null; // the character plays the algorithm's choices, so there is no opponent to draw
  }

  function previewLoop(now) {
    const { player } = preview;
    Sim.setRung(player, hoverRung ?? autopilot.at(player.t).rung);
    advance(preview, frameSeconds(now, previewTime));
    previewTime = now;
    previewView.draw(preview);
    if (player.t >= Sim.DURATION) newPreview();
    previewFrame = requestAnimationFrame(previewLoop);
  }

  function startPreview() {
    if (previewFrame || !previewVisible || dialog.open || reducedMotion.matches) return;
    previewTime = performance.now();
    previewFrame = requestAnimationFrame(previewLoop);
  }

  function stopPreview() {
    cancelAnimationFrame(previewFrame);
    previewFrame = 0;
  }

  function resizePreview() {
    previewView.resize();
    previewView.draw(preview);
  }

  previewButton.addEventListener("click", open);
  previewButton.addEventListener("pointermove", e => {
    if (e.pointerType === "mouse") hoverRung = previewView.rungAt(e.clientY);
  });
  previewButton.addEventListener("pointerleave", () => { hoverRung = null; });
  reducedMotion.addEventListener("change", () => { stopPreview(); startPreview(); });
  new IntersectionObserver(([entry]) => {
    previewVisible = entry.isIntersecting;
    if (previewVisible) startPreview();
    else stopPreview();
  }).observe(previewButton);

  window.addEventListener("resize", () => {
    if (!dialog.open) return;
    gameView.resize();
    gameView.draw(round);
  });

  newPreview();
  // The card also changes size without a window resize, for example when the web fonts load.
  new ResizeObserver(resizePreview).observe($("abrPreview"));
  // A still preview needs its character: draw again when the sprites are there.
  frames[0].addEventListener("load", () => previewView.draw(preview));
})();
