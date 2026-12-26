/* Rules of "Beat the Buffer". No drawing and no DOM here, so Node can run it too. */
(function (root) {
  const RUNGS = [
    { name: "240p", mbps: 0.5 },
    { name: "480p", mbps: 1.5 },
    { name: "720p", mbps: 3 },
    { name: "1080p", mbps: 6 },
    { name: "4K", mbps: 16 }
  ];
  const TOP = RUNGS.length - 1;

  const DURATION = 45; // seconds of video in one round
  const MAX_BUFFER = 10; // seconds
  const START_BUFFER = 4;
  const RESUME_BUFFER = 2; // buffer after a stall
  const STALL_TIME = 1.5; // how long the spinner shows
  const MAX_FILL = 2; // most buffer seconds gained per second

  const POINTS_PER_RUNG = 10; // per second: 240p gives 10, 4K gives 50
  const STALL_COST = 120;
  const SWITCH_COST = 5; // per rung

  // Chances of the three possible futures at each network change.
  const ODDS = [[0.6, 0.3, 0.1], [0.5, 0.3, 0.2], [0.7, 0.2, 0.1]];
  const OPTION_GAP = 0.9; // rungs between two futures

  const EVENTS = [
    { text: "🚇 Entering a tunnel", level: 0.1 },
    { text: "📥 Roommate starts a download", level: 1.1 },
    { text: "🍿 Microwave is on, bye Wi-Fi", level: 0.6 },
    { text: "🚀 5G!", level: 4 },
    { text: "🏠 Home Wi-Fi", level: 3.4 }
  ];

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function createRng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(options, rng) {
    let r = rng();
    for (const option of options) {
      r -= option.chance;
      if (r < 0) return option;
    }
    return options[options.length - 1];
  }

  // Three futures: one event and two plain levels, with the chances in random order.
  function createOptions(rng, previousEvent) {
    const events = EVENTS.filter(e => e !== previousEvent);
    const event = events[Math.floor(rng() * events.length)];
    const options = [{ level: event.level, text: event.text, event }];
    while (options.length < 3) {
      const level = 0.3 + rng() * 3.7;
      if (options.every(o => Math.abs(o.level - level) >= OPTION_GAP)) options.push({ level });
    }
    const odds = ODDS[Math.floor(rng() * ODDS.length)];
    const first = Math.floor(rng() * 3);
    options.forEach((o, i) => { o.chance = odds[(first + i) % 3]; });
    return options;
  }

  // The network is a list of sections. A level is a position on the ladder: 2 is exactly 720p.
  // The real level of a section is drawn from its options with the chances the player sees.
  function createTrace(rng) {
    const sections = [{ start: 0, level: 2.3, options: [] }];
    let t = 4;
    let previousEvent = null;
    while (t < DURATION) {
      const options = createOptions(rng, previousEvent);
      previousEvent = options[0].event;
      const chosen = pick(options, rng);
      sections.push({ start: t, level: chosen.level, text: chosen.text, options, chosen });
      t += 3.5 + rng() * 2.5;
    }
    return sections;
  }

  function sectionIndexAt(trace, t) {
    let i = trace.length - 1;
    while (i > 0 && trace[i].start > t) i--;
    return i;
  }

  // The network at time t if section i has the given level.
  function levelIfAt(trace, i, level, t) {
    const from = i > 0 ? trace[i - 1].level : level;
    const p = clamp((t - trace[i].start) / 0.9, 0, 1);
    const eased = p * p * (3 - 2 * p);
    const wobble = 0.12 * Math.sin(t * 2.3) + 0.06 * Math.sin(t * 5.1);
    return clamp(from + (level - from) * eased + wobble, 0.05, TOP + 0.15);
  }

  function levelAt(trace, t) {
    const i = sectionIndexAt(trace, t);
    return levelIfAt(trace, i, trace[i].level, t);
  }

  function levelToMbps(level) {
    const i = clamp(Math.floor(level), 0, TOP - 1);
    const low = RUNGS[i].mbps;
    return low * Math.pow(RUNGS[i + 1].mbps / low, level - i);
  }

  function createPlayer() {
    return { t: 0, rung: 1, buffer: START_BUFFER, score: 0, stall: 0, stalls: 0, switches: 0, rungSeconds: 0 };
  }

  function setRung(player, rung) {
    const next = clamp(rung, 0, TOP);
    const distance = Math.abs(next - player.rung);
    if (!distance) return;
    player.rung = next;
    player.switches++;
    player.score -= SWITCH_COST * distance;
  }

  // Video time does not advance during a stall.
  function step(player, trace, dt) {
    if (player.stall > 0) {
      player.stall -= dt;
      if (player.stall <= 0) {
        player.stall = 0;
        player.buffer = RESUME_BUFFER;
      }
      return;
    }
    const fill = levelToMbps(levelAt(trace, player.t)) / RUNGS[player.rung].mbps - 1;
    player.t += dt;
    player.score += (player.rung + 1) * POINTS_PER_RUNG * dt;
    player.rungSeconds += player.rung * dt;
    player.buffer = Math.min(MAX_BUFFER, player.buffer + Math.min(fill, MAX_FILL) * dt);
    if (player.buffer <= 0) {
      player.buffer = 0;
      player.stall = STALL_TIME;
      player.stalls++;
      player.score -= STALL_COST;
    }
  }

  // Buffer-based ABR: a fuller buffer allows a higher rung. It decides once per 2 s segment.
  function bufferBasedRung(buffer) {
    return clamp(Math.floor(((buffer - 1.5) / 7) * RUNGS.length), 0, TOP);
  }

  // Plays the whole trace and records the state for each tick of video time.
  function runAlgorithm(trace, dt = 1 / 60) {
    const bot = createPlayer();
    const history = [];
    let nextDecision = 0;
    while (bot.t < DURATION) {
      if (bot.t >= nextDecision) {
        setRung(bot, bufferBasedRung(bot.buffer));
        nextDecision += 2;
      }
      step(bot, trace, dt);
      history[Math.round(bot.t / dt)] = { rung: bot.rung, score: bot.score };
    }
    return { final: bot, at: t => history[clamp(Math.round(t / dt), 1, history.length - 1)] };
  }

  const api = {
    RUNGS, TOP, DURATION, MAX_BUFFER, STALL_COST, SWITCH_COST,
    createRng, createTrace, sectionIndexAt, levelIfAt, levelAt, levelToMbps, createPlayer, setRung, step, runAlgorithm
  };
  if (typeof module !== "undefined") module.exports = api;
  else root.AbrSim = api;
})(globalThis);
