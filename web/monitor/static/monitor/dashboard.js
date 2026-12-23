// 관제 화면: 5초마다 상태를 받아 화면을 갱신한다.
(function () {
  const F = window.FARM;
  let hours = 24;
  const charts = {};
  const $ = (id) => document.getElementById(id);
  const fmt = (v, d = 1) => (v === null || v === undefined ? "-" : Number(v).toLocaleString("ko-KR", { maximumFractionDigits: d }));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // GA4 이벤트 (측정 ID가 없으면 아무 일도 하지 않음)
  function track(name, params) {
    if (typeof window.gtag === "function") window.gtag("event", name, params || {});
  }

  const STATUS = { ok: "정상", out: "목표 밖", fault: "센서 이상", none: "값 없음" };
  const DIGITS = { temp: 1, humidity: 1, co2: 0, par: 0, ec: 2, ph: 2 };

  function renderStatus(s) {
    $("clock").textContent = `가상 시각 ${s.now} · ${s.is_day ? "낮" : "밤"} · 5초마다 갱신`;
    $("k-day").textContent = `${s.day}일째`;
    $("k-stage").textContent = s.stage;
    $("k-poll").textContent = `${fmt(s.pollinated_total, 0)}송이`;
    $("k-harvest").textContent = `${fmt(s.harvest_total, 0)}개`;
    $("k-alert").textContent = `${s.alert_count}건`;
    $("k-alert-box").classList.toggle("alert", s.alert_count > 0);

    $("sensors").innerHTML = s.sensors.map((x) => {
      const t = x.target ? `목표 ${fmt(x.target[0], 2)}~${fmt(x.target[1], 2)}` : "목표 없음";
      return `<div class="sensor ${x.status}"><span class="badge ${x.status}">${STATUS[x.status]}</span>
        <div class="lbl">${esc(x.label)}</div>
        <div class="val">${fmt(x.value, DIGITS[x.kind] ?? 1)}<small>${esc(x.unit || "")}</small></div>
        <div class="tgt">${t}</div></div>`;
    }).join("");

    $("devices").innerHTML = s.actuators.map((a) =>
      `<div class="dev ${a.on ? "on" : ""}" title="${esc(a.since ? a.since + " · " + (a.reason || "") : "")}">
        <span class="n">${esc(a.label)}</span><span class="s">${a.on ? "ON" : "OFF"}</span></div>`).join("");

    $("alerts").innerHTML = s.alerts.length
      ? s.alerts.map((a) => `<div class="alert-row">
          <span class="lv ${esc(a.level)}">${a.level === "CRITICAL" ? "심각" : a.level === "INFO" ? "알림" : "주의"}</span>
          <div class="msg">${esc(a.message)}<small>${esc(a.ts)}</small></div>
          <button class="ack" data-id="${a.id}" data-level="${esc(a.level)}">확인</button></div>`).join("")
      : '<p class="muted">미확인 경보가 없습니다.</p>';

    $("summary").innerHTML = s.summary.map((d) => `<tr><td>${d.date}</td><td>${esc(d.stage)}</td>
      <td>${fmt(d.avg_temp)}°C</td><td>${fmt(d.in_range)}%</td><td>${fmt(d.dli)}</td>
      <td>${fmt(d.led_hours)}h</td><td>${fmt(d.harvest, 0)}개</td></tr>`).join("");
  }

  // ---- 그래프
  const short = (t) => t.slice(5);       // "2027-02-23 12:00" → "02-23 12:00"
  function lineSet(label, data, color, axis, dashed) {
    return { label, data, borderColor: color, backgroundColor: color, borderWidth: dashed ? 1.2 : 1.6,
      borderDash: dashed ? [4, 3] : [], pointRadius: 0, stepped: dashed ? true : false, yAxisID: axis, spanGaps: false };
  }
  function makeChart(id, datasets, y, y2) {
    const scales = { x: { ticks: { maxTicksLimit: 8, autoSkip: true } }, y };
    if (y2) scales.y2 = { ...y2, position: "right", grid: { drawOnChartArea: false } };
    return new Chart($(id), { type: "line", data: { labels: [], datasets },
      options: { animation: false, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { boxWidth: 12, font: { size: 11 } } } }, scales } });
  }
  function initCharts() {
    charts.temp = makeChart("c-temp", [lineSet("온도(°C)", [], "#d33a2c", "y"),
      lineSet("목표 최저(낮/밤)", [], "#3f8f5f", "y", true), lineSet("목표 최고(낮/밤)", [], "#3f8f5f", "y", true)],
      { title: { display: true, text: "°C" } });
    charts.hum = makeChart("c-hum", [lineSet("습도(%)", [], "#2b6cb0", "y"), lineSet("빛(PAR)", [], "#e89a1c", "y2")],
      { title: { display: true, text: "%" } }, { title: { display: true, text: "µmol/m²/s" }, min: 0 });
    charts.ec = makeChart("c-ec", [lineSet("EC(dS/m)", [], "#2f7d4f", "y"), lineSet("pH", [], "#7c4dbe", "y2")],
      { title: { display: true, text: "EC" } }, { title: { display: true, text: "pH" } });
  }
  function renderSeries(d) {
    const labels = d.labels.map(short), s = d.series;
    const set = (c, arrs) => { c.data.labels = labels; arrs.forEach((a, i) => (c.data.datasets[i].data = a)); c.update(); };
    set(charts.temp, [s.temp, s.temp_min, s.temp_max]);
    set(charts.hum, [s.humidity, s.par]);
    set(charts.ec, [s.ec, s.ph]);
  }

  // ---- 서버와 주고받기
  async function getJSON(url) {
    const r = await fetch(url, { credentials: "same-origin" });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }
  async function refresh() {
    try {
      const [s, d] = await Promise.all([getJSON(F.statusUrl), getJSON(`${F.seriesUrl}?hours=${hours}`)]);
      if (s.ready) { renderStatus(s); renderSeries(d); }
      else $("clock").textContent = "아직 기록이 없습니다. 제어 프로그램(또는 web/live.py)을 먼저 실행하세요.";
      $("live").classList.remove("stale"); $("live").textContent = "● 실시간";
    } catch (e) {
      $("live").classList.add("stale"); $("live").textContent = "● 연결 끊김";
    }
  }

  $("range").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    hours = Number(b.dataset.h);
    document.querySelectorAll("#range button").forEach((x) => x.classList.toggle("on", x === b));
    track("range_change", { hours });
    refresh();
  });
  $("alerts").addEventListener("click", async (e) => {
    const b = e.target.closest(".ack"); if (!b) return;
    b.disabled = true;
    await fetch(F.ackUrl.replace("ID", b.dataset.id), { method: "POST", headers: { "X-CSRFToken": F.csrf }, credentials: "same-origin" });
    track("alert_ack", { level: b.dataset.level });
    refresh();
  });
  $("to-admin").addEventListener("click", () => track("open_admin"));

  initCharts();
  refresh();
  setInterval(refresh, F.refreshMs);
})();
