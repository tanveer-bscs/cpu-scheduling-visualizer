"use strict";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const COLORS = ["#6c8cff", "#38d6c4", "#ffc857", "#ff8fa3", "#b59cff", "#7ee081", "#ff9f5a", "#5ac8fa", "#e58bd8", "#c9d65a"];
const ID_PATTERN = /^[A-Za-z0-9_-]{1,8}$/;

/* ================= Shared helpers ================= */
let toastTimer;
function toast(message, isError = false) {
  const box = $("#toast");
  box.textContent = message;
  box.className = "toast show" + (isError ? " error" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), 3200);
}

// Returns the integer in an input, or null (with an error message) if invalid.
function readInt(selector, name, min, max) {
  const text = $(selector).value.trim();
  const value = Number(text);
  if (text === "" || !Number.isInteger(value) || value < min || value > max) {
    toast(`${name} must be a whole number from ${min} to ${max}.`, true);
    $(selector).focus();
    return null;
  }
  return value;
}

function showPage(id) {
  $$(".page").forEach((p) => p.classList.toggle("active", p.id === id));
  $$(".nav-link").forEach((b) => b.classList.toggle("active", b.dataset.page === id));
  $("#sidebar").classList.remove("open");
  window.scrollTo(0, 0);
}

// Percentage of part/whole to one decimal place, rounded half-up using integer maths only.
// (Floating point gives 23/80*100 = 28.749999999999996, which toFixed(1) shows as 28.7 instead of 28.8.)
function percentText(part, whole) {
  const tenths = Math.floor((2000 * part + whole) / (2 * whole));
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

// Every row tied for the best value is highlighted, including when all values are 0.
// A row may supply its own display text (row.text) instead of value.toFixed(decimals).
function barChart(rows, decimals = 2) {
  const values = rows.map((r) => r.value);
  const max = Math.max(...values);
  const min = Math.min(...values);
  return rows.map((r) => {
    const bestValue = r.higherIsBetter ? max : min;
    const isBest = Math.abs(r.value - bestValue) < 1e-9;
    const width = max > 0 ? (r.value / max) * 100 : 0;
    return `
    <div class="bar-row"><span>${r.label}</span>
      <div class="track"><div class="fill ${isBest ? "best" : ""}" style="width:${width}%"></div></div>
      <span>${r.text ?? r.value.toFixed(decimals)}${r.unit || ""}</span></div>`;
  }).join("");
}

/* ================= MODULE 1: CPU SCHEDULING ================= */
const ALGORITHMS = {
  fcfs: { name: "FCFS", note: "Runs processes in order of arrival. Ties keep the order in which they were added." },
  sjf: { name: "SJF", note: "When the CPU is free, picks the arrived process with the shortest burst. Ties: earlier arrival, then order added." },
  rr: { name: "Round Robin", note: "Each process runs for at most one quantum. A process arriving as a slice ends joins the queue before the preempted one." },
  priority: { name: "Priority", note: "When the CPU is free, picks the arrived process with the best priority. Ties: earlier arrival, then order added." },
};

/* Pure scheduling function: returns the Gantt timeline and per-process metrics. */
function schedule(input, algorithm, quantum = 2, priorityRule = "low") {
  const procs = input.map((p, index) => ({ ...p, index, remaining: p.burst, start: null, completion: null }));
  const byArrival = [...procs].sort((a, b) => a.arrival - b.arrival || a.index - b.index);
  const timeline = [];
  let time = 0;

  const run = (p, duration) => {
    if (p.start === null) p.start = time;
    timeline.push({ id: p.id, index: p.index, start: time, end: time + duration });
    time += duration;
    p.remaining -= duration;
    if (p.remaining === 0) p.completion = time;
  };
  const idleUntil = (t) => { timeline.push({ id: null, start: time, end: t }); time = t; };

  if (algorithm === "rr") {
    const queue = [];
    let next = 0;
    const admit = () => { while (next < byArrival.length && byArrival[next].arrival <= time) queue.push(byArrival[next++]); };
    admit();
    while (queue.length || next < byArrival.length) {
      if (!queue.length) { idleUntil(byArrival[next].arrival); admit(); continue; }
      const p = queue.shift();
      run(p, Math.min(quantum, p.remaining));
      admit(); // new arrivals first ...
      if (p.remaining > 0) queue.push(p); // ... then the preempted process
    }
  } else {
    const sign = priorityRule === "low" ? 1 : -1;
    const key = { fcfs: (p) => p.arrival, sjf: (p) => p.burst, priority: (p) => sign * p.priority }[algorithm];
    let pending = [...byArrival];
    while (pending.length) {
      const ready = pending.filter((p) => p.arrival <= time);
      if (!ready.length) { idleUntil(pending[0].arrival); continue; }
      ready.sort((a, b) => key(a) - key(b) || a.arrival - b.arrival || a.index - b.index);
      run(ready[0], ready[0].burst);
      pending = pending.filter((p) => p !== ready[0]);
    }
  }

  const results = procs.map((p) => {
    const turnaround = p.completion - p.arrival;
    return { ...p, turnaround, waiting: turnaround - p.burst, response: p.start - p.arrival };
  });
  const average = (field) => results.reduce((sum, r) => sum + r[field], 0) / results.length;
  const busy = results.reduce((sum, r) => sum + r.burst, 0);
  return {
    timeline, results,
    avgWaiting: average("waiting"),
    avgTurnaround: average("turnaround"),
    avgResponse: average("response"),
    utilization: (busy / time) * 100,
  };
}

const SAMPLES = {
  classic: [["P1", 0, 7, 2], ["P2", 2, 4, 1], ["P3", 4, 1, 4], ["P4", 5, 4, 3]],
  idle: [["P1", 2, 3, 2], ["P2", 3, 2, 1], ["P3", 10, 4, 3]],
};
let processes = [];
const color = (i) => COLORS[i % COLORS.length];

function renderProcesses() {
  $("#processTable").innerHTML = processes.length
    ? `<thead><tr><th>Process</th><th>Arrival</th><th>Burst</th><th>Priority</th><th></th></tr></thead><tbody>` +
      processes.map((p, i) => `<tr><td><span class="dot" style="background:${color(i)}"></span>${p.id}</td><td>${p.arrival}</td><td>${p.burst}</td><td>${p.priority}</td>
        <td><button class="btn danger small" data-remove="${i}">Remove</button></td></tr>`).join("") + "</tbody>"
    : `<tbody><tr><td class="empty">No processes yet. Add one above or load a sample.</td></tr></tbody>`;
  $("#cpuResults").hidden = true; // old results no longer match the inputs
}

function loadSample(name) {
  processes = SAMPLES[name].map(([id, arrival, burst, priority]) => ({ id, arrival, burst, priority }));
  suggestId();
  renderProcesses();
}

function suggestId() {
  let n = 1;
  while (processes.some((p) => p.id.toLowerCase() === "p" + n)) n++;
  $("#pid").value = "P" + n;
}

function addProcess(event) {
  event.preventDefault();
  const id = $("#pid").value.trim();
  if (!ID_PATTERN.test(id)) return toast("Process ID: 1–8 letters, digits, - or _.", true);
  if (processes.some((p) => p.id.toLowerCase() === id.toLowerCase())) return toast(`Process ${id} already exists.`, true);
  if (processes.length >= 20) return toast("The limit is 20 processes.", true);
  const arrival = readInt("#arrival", "Arrival time", 0, 1000); if (arrival === null) return;
  const burst = readInt("#burst", "Burst time", 1, 200); if (burst === null) return;
  const priority = readInt("#priority", "Priority", 0, 100); if (priority === null) return;
  processes.push({ id, arrival, burst, priority });
  renderProcesses();
  suggestId();
  $("#burst").value = "";
  $("#burst").focus();
}

function runSimulation() {
  if (!processes.length) return toast("Add at least one process first.", true);
  const algorithm = $("#algorithm").value;
  const quantum = readInt("#quantum", "Time quantum", 1, 200); if (quantum === null) return;
  const rule = $("#priorityRule").value;
  const result = schedule(processes, algorithm, quantum, rule);
  const name = ALGORITHMS[algorithm].name + (algorithm === "rr" ? ` (q = ${quantum})` : "");
  $("#cpuResults").hidden = false;

  $("#cpuStats").innerHTML = [
    ["Average Waiting Time", result.avgWaiting.toFixed(2)],
    ["Average Turnaround Time", result.avgTurnaround.toFixed(2)],
    ["Average Response Time", result.avgResponse.toFixed(2)],
    ["CPU Utilization", result.utilization.toFixed(1) + "%"],
  ].map(([label, value]) => `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`).join("");

  $("#ganttTitle").textContent = `Gantt Chart: ${name}`;
  $("#gantt").innerHTML = result.timeline.map((s, i) => {
    const label = s.id ?? "Idle";
    return `<div class="slot ${s.id === null ? "idle" : ""}" data-id="${s.id ?? ""}" title="${label}: ${s.start} to ${s.end} (${s.end - s.start} units)"
      style="flex-grow:${s.end - s.start};${s.id === null ? "" : `background:${color(s.index)};`}animation-delay:${Math.min(i * 0.08, 2)}s">
      ${label}<small class="start">${s.start}</small><small class="end">${s.end}</small></div>`;
  }).join("");
  $("#execOrder").innerHTML = result.timeline.map((s) => `<span class="chip">${s.id ?? "Idle"}</span>`).join("→");

  $("#resultTable").innerHTML =
    `<thead><tr><th>Process</th><th>Arrival</th><th>Burst</th><th>Priority</th><th>Completion</th><th>Turnaround</th><th>Waiting</th><th>Response</th></tr></thead><tbody>` +
    result.results.map((r, i) => `<tr data-id="${r.id}"><td><span class="dot" style="background:${color(i)}"></span>${r.id}</td><td>${r.arrival}</td><td>${r.burst}</td><td>${r.priority}</td>
      <td>${r.completion}</td><td>${r.turnaround}</td><td>${r.waiting}</td><td>${r.response}</td></tr>`).join("") + "</tbody>";

  renderComparison(quantum, rule);
}

function renderComparison(quantum, rule) {
  const all = Object.keys(ALGORITHMS).map((key) => ({ name: ALGORITHMS[key].name, ...schedule(processes, key, quantum, rule) }));
  const metrics = [["avgWaiting", "Average Waiting"], ["avgTurnaround", "Average Turnaround"], ["avgResponse", "Average Response"]];
  $("#compareCharts").innerHTML = metrics.map(([field, title]) =>
    `<div><h3>${title}</h3>${barChart(all.map((a) => ({ label: a.name === "Round Robin" ? "RR" : a.name, value: a[field] })))}</div>`).join("");

  const best = Math.min(...all.map((a) => a.avgWaiting));
  $("#compareTable").innerHTML =
    `<thead><tr><th>Algorithm</th><th>Avg Waiting</th><th>Avg Turnaround</th><th>Avg Response</th><th>CPU Utilization</th></tr></thead><tbody>` +
    all.map((a) => `<tr class="${a.avgWaiting === best ? "best" : ""}"><td>${a.name}${a.avgWaiting === best ? " ★ lowest waiting" : ""}</td><td>${a.avgWaiting.toFixed(2)}</td>
      <td>${a.avgTurnaround.toFixed(2)}</td><td>${a.avgResponse.toFixed(2)}</td><td>${a.utilization.toFixed(1)}%</td></tr>`).join("") + "</tbody>";
}

/* ================= MODULE 2: RESOURCE MANAGEMENT ================= */
// totals: Map(resource -> units); procs: Map(pid -> Map(resource -> held))
// queues: Map(resource -> [{pid, units}]) served strictly first-in, first-out.
const rm = { totals: new Map(), procs: new Map(), queues: new Map(), log: [] };

const held = (pid, res) => rm.procs.get(pid).get(res) || 0;
const available = (res) => rm.totals.get(res) - [...rm.procs.keys()].reduce((sum, pid) => sum + held(pid, res), 0);
const waitingFor = (pid) => [...rm.queues].find(([, q]) => q.some((e) => e.pid === pid));
const logEvent = (message) => rm.log.unshift(message);

function setTotals(text) {
  const totals = new Map();
  for (const part of text.split(",")) {
    const clean = part.trim().replace(/\s+/g, " "); // "Disk   Drive" and "Disk Drive" are the same name
    const match = clean.match(/^([A-Za-z][A-Za-z0-9 _-]{0,15})\s*:\s*(\d+)$/);
    const name = match && match[1].trim();
    const units = match && Number(match[2]);
    if (!match || units < 1 || units > 1000) return toast("Use the form Name:units (1–1000), e.g. Printer:3, Disk:5", true), false;
    if ([...totals.keys()].some((k) => k.toLowerCase() === name.toLowerCase())) return toast(`Resource "${name}" is listed twice.`, true), false;
    totals.set(name, units);
  }
  if (totals.size > 8) return toast("The limit is 8 resource types.", true), false;
  rm.totals = totals;
  rm.procs = new Map();
  rm.queues = new Map([...totals.keys()].map((k) => [k, []]));
  rm.log = [];
  logEvent(`System reset: ${[...totals].map(([k, v]) => `${k} = ${v}`).join(", ")}`);
  renderResources();
  return true;
}

function addResourceProcess(pid) {
  if (!ID_PATTERN.test(pid)) return toast("Process ID: 1–8 letters, digits, - or _.", true);
  if ([...rm.procs.keys()].some((k) => k.toLowerCase() === pid.toLowerCase())) return toast(`Process ${pid} already exists.`, true);
  if (rm.procs.size >= 20) return toast("The limit is 20 processes.", true);
  rm.procs.set(pid, new Map());
  logEvent(`${pid} added.`);
  renderResources();
}

// Grant requests from the front of a queue for as long as the front one fits.
function serveQueue(res) {
  const queue = rm.queues.get(res);
  while (queue.length && queue[0].units <= available(res)) {
    const { pid, units } = queue.shift();
    rm.procs.get(pid).set(res, held(pid, res) + units);
    logEvent(`✅ ${pid} left the queue and received ${units} ${res}.`);
  }
}

function requestResource(pid, res, units) {
  if (waitingFor(pid)) return toast(`${pid} is blocked and cannot make another request.`, true);
  if (held(pid, res) + units > rm.totals.get(res))
    return toast(`Rejected: ${pid} would need more ${res} than the system has (${rm.totals.get(res)}).`, true);
  const queue = rm.queues.get(res);
  if (!queue.length && units <= available(res)) {
    rm.procs.get(pid).set(res, held(pid, res) + units);
    logEvent(`✅ ${pid} was allocated ${units} ${res}.`);
    toast("Request granted.");
  } else {
    queue.push({ pid, units });
    logEvent(`⏳ ${pid} is waiting for ${units} ${res} (position ${queue.length}).`);
    toast(`${pid} added to the ${res} waiting queue.`);
  }
  renderResources();
}

function releaseResource(pid, res, units) {
  if (waitingFor(pid)) return toast(`${pid} is blocked. Terminate it to free its resources.`, true);
  if (units > held(pid, res)) return toast(`${pid} holds only ${held(pid, res)} ${res}.`, true);
  rm.procs.get(pid).set(res, held(pid, res) - units);
  logEvent(`↩ ${pid} released ${units} ${res}.`);
  toast("Resources released.");
  serveQueue(res);
  renderResources();
}

function terminateProcess(pid) {
  rm.procs.delete(pid);
  for (const [res, queue] of rm.queues) rm.queues.set(res, queue.filter((e) => e.pid !== pid));
  logEvent(`✖ ${pid} terminated; its resources were freed.`);
  [...rm.totals.keys()].forEach(serveQueue);
  renderResources();
}

/* Deadlock detection: assume every running process eventually finishes, serve the
   FIFO queues with what it frees, and repeat. Anyone still blocked is stuck. */
function findDeadlocked() {
  const work = new Map([...rm.totals.keys()].map((r) => [r, available(r)]));
  const queues = new Map([...rm.queues].map(([r, q]) => [r, [...q]]));
  const blocked = new Set([...queues.values()].flat().map((e) => e.pid));
  const runnable = [...rm.procs.keys()].filter((pid) => !blocked.has(pid));
  while (runnable.length) {
    const pid = runnable.pop();
    for (const res of rm.totals.keys()) work.set(res, work.get(res) + held(pid, res));
    for (const [res, queue] of queues) {
      while (queue.length && queue[0].units <= work.get(res)) {
        // It borrows these units, finishes and returns them, so "work" is unchanged.
        const entry = queue.shift();
        runnable.push(entry.pid);
      }
    }
  }
  return [...queues.values()].flat().map((e) => e.pid);
}

function renderResources() {
  const names = [...rm.totals.keys()];
  const pids = [...rm.procs.keys()];
  const fill = (select, values, empty) => {
    const old = select.value;
    select.innerHTML = values.length ? values.map((v) => `<option>${v}</option>`).join("") : `<option value="">${empty}</option>`;
    if (values.includes(old)) select.value = old;
  };
  fill($("#reqProcess"), pids, "Add a process first");
  fill($("#reqResource"), names, "Set resources first");
  ["#requestBtn", "#releaseBtn", "#terminateBtn"].forEach((s) => ($(s).disabled = !pids.length));

  $("#resourceMeters").innerHTML = names.map((res) => {
    const total = rm.totals.get(res), free = available(res);
    return `<div class="card meter"><h2>${res}</h2><strong>${free}</strong> of ${total} available
      <div class="track" title="${total - free} allocated"><div class="fill" style="width:${((total - free) / total) * 100}%"></div></div></div>`;
  }).join("");

  const row = (label, cells) => `<tr><td>${label}</td>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  $("#allocTable").innerHTML =
    `<thead><tr><th>Process</th>${names.map((n) => `<th>${n}</th>`).join("")}<th>State</th></tr></thead><tbody>` +
    pids.map((pid) => {
      const wait = waitingFor(pid);
      const state = wait ? `⏳ Waiting for ${wait[1].find((e) => e.pid === pid).units} ${wait[0]}` : "● Ready";
      return row(pid, [...names.map((n) => held(pid, n)), state]);
    }).join("") +
    row("<b>Allocated</b>", [...names.map((n) => rm.totals.get(n) - available(n)), ""]) +
    row("<b>Available</b>", [...names.map(available), ""]) + "</tbody>";

  $("#queues").innerHTML = names.map((res) => {
    const q = rm.queues.get(res);
    return `<div class="queue"><b>${res}</b>${q.length ? q.map((e, i) => `<span class="chip">${i + 1}. ${e.pid} (${e.units})</span>`).join("→") : '<span class="hint">empty</span>'}</div>`;
  }).join("");
  $("#log").innerHTML = rm.log.map((m) => `<li>${m}</li>`).join("");

  const stuck = findDeadlocked();
  $("#deadlock").hidden = !stuck.length;
  $("#deadlock").textContent = stuck.length ? `⚠ Deadlock detected: ${[...stuck].sort().join(", ")} can never proceed. Terminate one of the processes involved to recover.` : "";
}

function handleRequest(isRelease) {
  const pid = $("#reqProcess").value, res = $("#reqResource").value;
  if (!rm.procs.has(pid) || !rm.totals.has(res)) return toast("Set resources and add a process first.", true);
  const units = readInt("#reqUnits", "Units", 1, 1000); if (units === null) return;
  (isRelease ? releaseResource : requestResource)(pid, res, units);
}

function queueScenario() {
  $("#totals").value = "Disk:5";
  setTotals("Disk:5");
  ["P1", "P2", "P3"].forEach(addResourceProcess);
  requestResource("P1", "Disk", 3);
  requestResource("P2", "Disk", 4);
  requestResource("P3", "Disk", 1);
  toast("P2 and P3 are queued. Now release 3 Disk from P1.");
  $("#reqProcess").value = "P1";
  $("#reqUnits").value = 3;
}

function deadlockScenario() {
  $("#totals").value = "Printer:1, Scanner:1";
  setTotals("Printer:1, Scanner:1");
  ["P1", "P2"].forEach(addResourceProcess);
  requestResource("P1", "Printer", 1);
  requestResource("P2", "Scanner", 1);
  requestResource("P1", "Scanner", 1);
  requestResource("P2", "Printer", 1);
}

/* ================= MODULE 3: PAGE REPLACEMENT ================= */
function paging(refs, frameCount, algorithm) {
  const frames = Array(frameCount).fill(null);
  const loadedAt = Array(frameCount).fill(-1);
  const usedAt = Array(frameCount).fill(-1);
  let hits = 0;
  const steps = refs.map((page, time) => {
    let slot = frames.indexOf(page);
    const hit = slot !== -1;
    let replaced = null;
    if (hit) hits++;
    else {
      slot = frames.indexOf(null);
      if (slot === -1) {
        const age = algorithm === "fifo" ? loadedAt : usedAt; // oldest load vs oldest use
        slot = age.indexOf(Math.min(...age));
        replaced = frames[slot];
      }
      frames[slot] = page;
      loadedAt[slot] = time;
    }
    usedAt[slot] = time;
    return { page, hit, slot, replaced, frames: [...frames] };
  });
  return { steps, hits, faults: refs.length - hits, ratio: hits / refs.length };
}

const mem = { results: null, algo: "fifo", step: 0, timer: null };

function stopPlay() {
  clearInterval(mem.timer);
  mem.timer = null;
  $("#playSteps").textContent = "▶ Play";
}

function simulatePaging(event) {
  if (event) event.preventDefault();
  const tokens = $("#refString").value.split(/[\s,]+/).filter(Boolean);
  if (!tokens.length) return toast("Enter a page reference string.", true);
  if (tokens.some((t) => !/^\d{1,3}$/.test(t))) return toast("Page numbers must be whole numbers from 0 to 999.", true);
  if (tokens.length > 100) return toast("The limit is 100 references.", true);
  const frameCount = readInt("#frames", "Frame count", 1, 10); if (frameCount === null) return;
  const refs = tokens.map(Number);
  stopPlay();
  mem.results = { fifo: paging(refs, frameCount, "fifo"), lru: paging(refs, frameCount, "lru") };
  mem.step = refs.length;
  $("#memResults").hidden = false;

  const { fifo, lru } = mem.results;
  $("#memStats").innerHTML = [["FIFO", fifo], ["LRU", lru]].map(([name, r]) =>
    `<div class="stat"><span>${name}: page faults / hits / hit ratio</span><strong>${r.faults} / ${r.hits} / ${percentText(r.hits, refs.length)}%</strong></div>`).join("");
  $("#verdict").textContent = fifo.faults === lru.faults
    ? `Both algorithms cause ${fifo.faults} page faults on this input.`
    : `${fifo.faults < lru.faults ? "FIFO" : "LRU"} performs better here, with ${Math.abs(fifo.faults - lru.faults)} fewer page fault(s).`;
  $("#memCharts").innerHTML =
    `<div><h3>Page faults (lower is better)</h3>${barChart([{ label: "FIFO", value: fifo.faults }, { label: "LRU", value: lru.faults }], 0)}</div>
     <div><h3>Hit ratio (higher is better)</h3>${barChart([{ label: "FIFO", value: fifo.ratio * 100, text: percentText(fifo.hits, refs.length), unit: "%", higherIsBetter: true }, { label: "LRU", value: lru.ratio * 100, text: percentText(lru.hits, refs.length), unit: "%", higherIsBetter: true }], 1)}</div>`;

  // Fault counts for every supported frame count, 1 to 10 (shows Belady's anomaly when it occurs)
  const sizes = Array.from({ length: 10 }, (_, i) => i + 1);
  const table = sizes.map((n) => ({ n, fifo: paging(refs, n, "fifo").faults, lru: paging(refs, n, "lru").faults }));
  $("#frameChart").innerHTML = `<div class="table-wrap"><table><thead><tr><th>Frames</th>${sizes.map((n) => `<th>${n}</th>`).join("")}</tr></thead><tbody>
    <tr><td>FIFO</td>${table.map((r) => `<td>${r.fifo}</td>`).join("")}</tr>
    <tr><td>LRU</td>${table.map((r) => `<td>${r.lru}</td>`).join("")}</tr></tbody></table></div>`;
  const frameText = (n) => `${n} frame${n === 1 ? "" : "s"}`;
  const anomalies = table.slice(1).map((r, i) => ({ from: i + 1, before: table[i].fifo, after: r.fifo })).filter((a) => a.after > a.before);
  $("#beladyNote").textContent = anomalies.length
    ? `Belady's anomaly detected for FIFO (frame counts 1–10 checked): ` +
      anomalies.map((a) => `${a.before} faults with ${frameText(a.from)} but ${a.after} with ${frameText(a.from + 1)}`).join("; ") + "."
    : "No Belady's anomaly for FIFO with 1–10 frames.";
  renderTrace();
}

// Draws the first mem.step references of the selected algorithm.
function renderTrace() {
  const { steps } = mem.results[mem.algo];
  const frameCount = steps[0].frames.length;
  const shown = (i) => i < mem.step;
  const cells = (content) => steps.map((s, i) => content(s, i)).join("");
  const current = (i) => (i === mem.step - 1 && mem.step < steps.length ? "current" : "");

  let html = `<thead><tr><th>Reference</th>${cells((s, i) => `<th class="${current(i)}">${s.page}</th>`)}</tr></thead><tbody>`;
  for (let f = 0; f < frameCount; f++) {
    html += `<tr><th>Frame ${f + 1}</th>${cells((s, i) => {
      if (!shown(i)) return "<td></td>";
      const mark = s.slot === f ? (s.hit ? "used" : "changed") : "";
      return `<td class="${mark} ${current(i)}">${s.frames[f] ?? "–"}</td>`;
    })}</tr>`;
  }
  html += `<tr><th>Result</th>${cells((s, i) => shown(i) ? `<td class="${s.hit ? "hit" : "fault"}">${s.hit ? "Hit" : "Fault"}</td>` : "<td></td>")}</tr>`;
  html += `<tr><th>Replaced</th>${cells((s, i) => `<td>${shown(i) ? s.replaced ?? "–" : ""}</td>`)}</tr></tbody>`;
  $("#pageTable").innerHTML = html;

  const step = steps[mem.step - 1];
  const contents = step ? step.frames : Array(frameCount).fill(null);
  const done = steps.slice(0, mem.step);
  const hits = done.filter((s) => s.hit).length;
  const message = !step ? "Press Play or Next to begin."
    : `Step ${mem.step}/${steps.length}: page ${step.page} → ${step.hit ? "HIT" : "FAULT"}${step.replaced === null ? "" : `, replaced page ${step.replaced}`}. Hits ${hits}, faults ${done.length - hits}.`;
  $("#liveFrames").innerHTML = contents.map((page, f) =>
    `<div class="frame ${page === null ? "" : "full"} ${step && step.slot === f ? (step.hit ? "hit" : "fault") : ""}">${page ?? ""}</div>`).join("") + `<p>${message}</p>`;
  $("#prevStep").disabled = mem.step === 0;
  $("#nextStep").disabled = mem.step === steps.length;
}

function moveTo(step) {
  mem.step = step;
  renderTrace();
}

function togglePlay() {
  if (mem.timer) return stopPlay();
  const total = mem.results[mem.algo].steps.length;
  if (mem.step >= total) moveTo(0);
  $("#playSteps").textContent = "⏸ Pause";
  mem.timer = setInterval(() => {
    moveTo(mem.step + 1);
    if (mem.step >= total) stopPlay();
  }, 700);
}

const PAGE_SAMPLES = {
  textbook: ["7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1", 3],
  belady: ["1 2 3 4 1 2 5 1 2 3 4 5", 3],
};
function loadPageSample(name) {
  [$("#refString").value, $("#frames").value] = PAGE_SAMPLES[name];
  simulatePaging();
}

/* ================= Event wiring ================= */
function runTestCase(name) {
  const cpu = (sample, algorithm) => {
    loadSample(sample);
    $("#algorithm").value = algorithm;
    $("#algorithm").dispatchEvent(new Event("change"));
    $("#quantum").value = 2;
    $("#priorityRule").value = "low";
    showPage("cpu");
    runSimulation();
  };
  const actions = {
    cpu1: () => cpu("classic", "fcfs"),
    cpu2: () => cpu("idle", "fcfs"),
    mem1: () => { showPage("memory"); loadPageSample("textbook"); },
    mem2: () => { showPage("memory"); loadPageSample("belady"); },
    res1: () => { showPage("resources"); queueScenario(); releaseResource("P1", "Disk", 3); },
    res2: () => { showPage("resources"); deadlockScenario(); },
  };
  actions[name]();
}

$$(".nav-link").forEach((b) => b.addEventListener("click", () => showPage(b.dataset.page)));
$$("[data-go]").forEach((c) => c.addEventListener("click", () => showPage(c.dataset.go)));
$("#menuBtn").addEventListener("click", () => $("#sidebar").classList.toggle("open"));

$("#processForm").addEventListener("submit", addProcess);
$("#processTable").addEventListener("click", (e) => {
  if (e.target.dataset.remove === undefined) return;
  processes.splice(Number(e.target.dataset.remove), 1);
  renderProcesses();
  suggestId();
});
$$("[data-sample]").forEach((b) => b.addEventListener("click", () => loadSample(b.dataset.sample)));
$("#clearProcesses").addEventListener("click", () => { processes = []; renderProcesses(); suggestId(); });
$("#runCpu").addEventListener("click", runSimulation);
$("#algorithm").addEventListener("change", (e) => {
  $("#algoNote").textContent = ALGORITHMS[e.target.value].note;
  $("#cpuResults").hidden = true;
});
["#quantum", "#priorityRule"].forEach((s) => $(s).addEventListener("input", () => ($("#cpuResults").hidden = true)));
// Hovering a result row highlights that process in the Gantt chart
$("#resultTable").addEventListener("mouseover", (e) => {
  const row = e.target.closest("tr[data-id]");
  if (!row) return;
  $("#gantt").classList.add("focus");
  $$("#gantt .slot").forEach((s) => s.classList.toggle("hl", s.dataset.id === row.dataset.id));
});
$("#resultTable").addEventListener("mouseleave", () => $("#gantt").classList.remove("focus"));

$("#totalForm").addEventListener("submit", (e) => { e.preventDefault(); if (setTotals($("#totals").value)) toast("Resources set."); });
$("#rpForm").addEventListener("submit", (e) => { e.preventDefault(); addResourceProcess($("#rpid").value.trim()); $("#rpid").value = ""; });
$("#requestForm").addEventListener("submit", (e) => { e.preventDefault(); handleRequest(false); });
$("#releaseBtn").addEventListener("click", () => handleRequest(true));
$("#terminateBtn").addEventListener("click", () => rm.procs.has($("#reqProcess").value) && terminateProcess($("#reqProcess").value));
$("#resourceDemo").addEventListener("click", queueScenario);

$("#pageForm").addEventListener("submit", simulatePaging);
$$("[data-page-sample]").forEach((b) => b.addEventListener("click", () => loadPageSample(b.dataset.pageSample)));
$$(".tab").forEach((t) => t.addEventListener("click", () => {
  stopPlay();
  $$(".tab").forEach((x) => x.classList.toggle("active", x === t));
  mem.algo = t.dataset.algo;
  renderTrace();
}));
$("#prevStep").addEventListener("click", () => { stopPlay(); moveTo(Math.max(0, mem.step - 1)); });
$("#nextStep").addEventListener("click", () => { stopPlay(); moveTo(Math.min(mem.results[mem.algo].steps.length, mem.step + 1)); });
$("#allSteps").addEventListener("click", () => { stopPlay(); moveTo(mem.results[mem.algo].steps.length); });
$("#playSteps").addEventListener("click", togglePlay);
$$("[data-test]").forEach((b) => b.addEventListener("click", () => runTestCase(b.dataset.test)));
// Editing paging inputs hides stale results
["#refString", "#frames"].forEach((s) => $(s).addEventListener("input", () => { stopPlay(); $("#memResults").hidden = true; }));

/* ================= Start-up ================= */
$("#algoNote").textContent = ALGORITHMS.fcfs.note;
loadSample("classic");
setTotals($("#totals").value);