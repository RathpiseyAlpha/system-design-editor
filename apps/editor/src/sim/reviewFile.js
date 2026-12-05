(() => {
  const byId = (id) => document.getElementById(id);
  const { frames, diagram } = JSON.parse(byId('review-data').textContent);
  const range = byId('time');
  const previous = byId('previous');
  const next = byId('next');
  const play = byId('play');
  const metrics = byId('metrics');
  const notes = byId('notes');
  const clock = byId('clock');
  const blocks = [...document.querySelectorAll('[data-block]')];
  const wires = [...document.querySelectorAll('[data-wire]')];
  const zones = [...document.querySelectorAll('[data-zone]')];
  const zoneById = new Map(diagram.zones.map((zone) => [zone.id, zone]));
  const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const last = frames.length - 1;
  let index = 0;
  let timer;

  function pause() {
    clearInterval(timer);
    timer = undefined;
    play.textContent = 'Play';
    metrics.parentElement.setAttribute('aria-live', 'polite');
  }

  function seek(time) {
    index = Math.max(0, Math.min(last, time));
    const frame = frames[index];
    range.value = String(index);
    range.setAttribute('aria-valuetext', `Second ${frame.t} of ${last}`);
    clock.textContent = `${frame.t} / ${last} s`;
    previous.disabled = index === 0;
    next.disabled = index === last;
    const latency = frame.served ? `${format.format(frame.p95)} ms estimated p95` : 'No served requests';
    metrics.textContent = `${format.format(frame.served)} of ${format.format(frame.offered)} req/s served · ${latency}`;
    notes.replaceChildren(...(frame.notes.length ? frame.notes : ['No new scenario event or notable block state at this second.']).map((message) => {
      const line = document.createElement('li');
      line.textContent = message;
      return line;
    }));
    const down = new Set(frame.zones);
    for (const element of zones) {
      let zone = zoneById.get(element.dataset.zone);
      let failed = false;
      for (let i = 0; zone && i < 40; i++, zone = zoneById.get(zone.parent)) {
        if (down.has(zone.id)) { failed = true; break; }
      }
      element.classList.toggle('failed', failed);
    }
    for (const [i, block] of blocks.entries()) {
      const state = frame.nodes[i];
      if (!state) continue;
      const [failed, utilization, ready, warming, size, queued] = state;
      block.classList.toggle('failed', failed);
      block.classList.toggle('busy', !failed && utilization >= 1);
      const capacity = size !== null ? `${size}×` : ready === null ? '' : `${ready} ready`;
      block.querySelector('.block-status').textContent = failed ? 'Offline' : warming ? `${warming} warming`
        : capacity || (queued ? `${format.format(queued)} queued` : `${format.format(utilization * 100)}%`);
    }
    for (const [i, wire] of wires.entries()) {
      const rate = frame.edges[i];
      const edge = diagram.edges[i];
      wire.classList.toggle('active', rate > 0);
      wire.classList.toggle('failed', rate < 0);
      wire.querySelector('title').textContent = rate < 0 ? 'Unavailable' : edge.kind === 'data' ? 'Data connection' : `${format.format(rate)}/s`;
    }
  }

  previous.addEventListener('click', () => { pause(); seek(index - 1); });
  next.addEventListener('click', () => { pause(); seek(index + 1); });
  range.addEventListener('input', () => { pause(); seek(Number(range.value)); });
  play.addEventListener('click', () => {
    if (timer !== undefined) { pause(); return; }
    if (index === last) seek(0);
    play.textContent = 'Pause';
    metrics.parentElement.setAttribute('aria-live', 'off');
    timer = setInterval(() => {
      seek(index + 1);
      if (index === last) pause();
    }, 1000);
  });
  play.disabled = last === 0;
  seek(0);
})();
