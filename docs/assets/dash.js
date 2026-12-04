/* Mastered Marketing — client performance dashboard
   Monthly historical view. One data.json per client.
   Rule: a missing number renders as "no data", NEVER as zero. */

let DATA = null;

/* Keyword facet selection. Only used by clients whose rankings carry `location`
   and/or `cluster` (e.g. a multi-site clinic tracking the same term in several
   postcodes). Selection persists while the month toggle is used, and falls back
   to ALL when the chosen value is absent from the month being shown. */
const KW_ALL = 'All';
let KW_LOC = KW_ALL, KW_CLUSTER = KW_ALL;

/* ─── formatters ─── */
const aud  = n => '$' + Math.round(n).toLocaleString('en-AU');
const aud2 = n => '$' + n.toFixed(2);
const num  = n => Math.round(n).toLocaleString('en-AU');
const has  = v => v !== null && v !== undefined;

/* delta vs the preceding month.
   higherIsBetter: true = up is good, false = up is bad (cost), null = neutral */
function delta(curr, prev, higherIsBetter) {
  if (!has(curr) || !has(prev) || prev === 0) return { cls:'delta-flat', str:'—' };
  const d = (curr - prev) / prev;
  const str = (d >= 0 ? '↑ +' : '↓ ') + Math.round(Math.abs(d) * 100) + '%';
  if (Math.abs(d) < 0.005)      return { cls:'delta-flat', str:'→ 0%' };
  if (higherIsBetter === null)  return { cls:'delta-flat', str };
  if (d > 0) return { cls: higherIsBetter ? 'delta-up'   : 'delta-cost-up',   str };
             return { cls: higherIsBetter ? 'delta-down' : 'delta-cost-down', str };
}

/* One sub-line slot under every value, so a percentage and a static note (e.g.
   "4,107 in top 10") land on the SAME baseline instead of stacking. A real delta
   wins the slot; otherwise the note takes it; otherwise the slot renders empty.
   The old '—' placeholder is deliberately dropped — it filled the row with dashes
   that carried no information and only pushed the layout around. */
function kpiHTML(label, value, d, note) {
  const real = d && d.str && d.str !== '—';
  const sub = real ? `<div class="kpi-delta ${d.cls}">${d.str}</div>`
            : note ? `<div class="kpi-delta kpi-note">${note}</div>`
            : '<div class="kpi-delta"></div>';
  return `<div class="kpi">
    <div class="kpi-label">${label}</div>
    <div class="kpi-value">${value}</div>
    ${sub}
  </div>`;
}
const emptyPanel = msg => `<div class="empty">${msg}</div>`;

/* ─── SUMMARY — the one line that tells the client whether the month was good.
   Written by the report skill into `summary`, because the framing needs judgement
   the dashboard can't apply. Hidden when absent rather than auto-generated:
   a machine-written verdict on a soft month is exactly how you roast yourself. ─── */
function renderSummary(m) {
  const wrap = document.getElementById('summary');
  if (!m.summary) { wrap.innerHTML = ''; wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  wrap.innerHTML = `<div class="summary-band">${m.summary}</div>`;
}

/* ─── 0. BUSINESS RESULTS — clinic-supplied, not pullable from any ad platform.
   Cost per patient is DERIVED from real ad spend ÷ patients the clinic confirmed,
   so it only appears when the clinic has actually given us the number. ─── */
function renderBusiness(m, prev) {
  const el = document.getElementById('business');
  const b = m.business, pb = prev && prev.business;
  /* optional section — hidden entirely unless the clinic has supplied figures */
  const wrap = document.getElementById('business-section');
  if (!b) { if (wrap) wrap.style.display = 'none'; el.innerHTML = ''; return; }
  if (wrap) wrap.style.display = '';

  const paidSpend = mo => {
    if (!mo) return null;
    const g = mo.google_ads, mt = mo.meta_ads;
    if (!g && !mt) return null;
    return (g && g.spend || 0) + (mt && mt.spend || 0);
  };
  const spend = paidSpend(m), pspend = paidSpend(prev);
  const cpp  = (has(spend)  && has(b.patients_from_ads)  && b.patients_from_ads  > 0)
             ? spend / b.patients_from_ads : null;
  const pcpp = (has(pspend) && pb && has(pb.patients_from_ads) && pb.patients_from_ads > 0)
             ? pspend / pb.patients_from_ads : null;

  const c = (label, value, d) => `<div class="card">
      <div class="card-label">${label}</div>
      <div class="card-value">${value}</div>
      <div class="card-delta ${d.cls}">${d.str}</div>
    </div>`;
  /* business.pending: the clinic hasn't sent this month's figure yet. Show an obvious
     "coming soon" box instead of a bare "no data", plus the note saying why. */
  const v = (x, fmt) => has(x) ? fmt(x)
    : (b.pending ? '<span class="na pending">Waiting on clinic</span>' : '<span class="na">no data</span>');

  /* Only show the figures the clinic actually supplies. A clinic that sends new
     patients alone gets one tile, not one tile and three "no data" boxes. */
  const tiles = [
    ['Appointments',      b.appointments,      pb && pb.appointments,      num,  true],
    ['New patients',      b.new_patients,      pb && pb.new_patients,      num,  true],
    ['Patients from ads', b.patients_from_ads, pb && pb.patients_from_ads, num,  true],
    ['Cost per patient',  cpp,                 pcpp,                       aud2, false],
  ].filter(t => has(t[1]) || has(t[2]));
  if (!tiles.length) { if (wrap) wrap.style.display = 'none'; el.innerHTML = ''; return; }
  let out = '<div class="card-row">' +
    tiles.map(t => c(t[0], v(t[1], t[3]), delta(t[1], t[2], t[4]))).join('') +
    '</div>';

  /* estimated return — only when the clinic has given us a customer value */
  if (has(b.avg_customer_value) && has(b.patients_from_ads)) {
    const est = b.avg_customer_value * b.patients_from_ads;
    out += `<div class="table-note">Estimated value of ads-driven patients:
      <strong>${aud(est)}</strong> — ${num(b.patients_from_ads)} patients at the clinic's
      average customer value of ${aud(b.avg_customer_value)}${has(spend)
        ? `, against ${aud(spend)} of ad spend` : ''}.</div>`;
  }
  if (b.pending) out += `<div class="pending-note">${b.pending}</div>`;
  out += '<div class="source-note">Supplied by the clinic — not measurable from the ad platforms.</div>';
  el.innerHTML = out;
}

/* ─── 1. PAID — big total cards with the Google/Meta split as pills ─── */
function renderPaid(m, prev) {
  const el = document.getElementById('paid');
  const g = m.google_ads, mt = m.meta_ads;
  const pg = prev && prev.google_ads, pm = prev && prev.meta_ads;
  if (!g && !mt) { el.innerHTML = emptyPanel('No paid advertising data recorded for this month.'); return; }

  /* total = sum of whatever platforms reported; cost/conv recalculated, never averaged */
  const tot = (a, b) => {
    if (!a && !b) return null;
    const spend = (a && a.spend || 0) + (b && b.spend || 0);
    const conv  = (a && a.conversions || 0) + (b && b.conversions || 0);
    return { spend, conversions: conv, cpa: conv > 0 ? spend / conv : null };
  };
  const t = tot(g, mt), pt = tot(pg, pm);

  /* OPT-IN (top-level `conversion_types_nested: true`): show each platform's
     `conversions_by_type` as a "made up of" line directly under that platform's pill,
     so the types read as PART of the platform's number rather than extras on top.
     Only for a platform whose types reconcile to its own conversions total. */
  const nestTypes = !!(DATA && DATA.conversion_types_nested);
  const ownTypes = p => {
    const bt = p && p.conversions_by_type;
    if (!bt) return null;
    const ks = Object.keys(bt).filter(k => has(bt[k]));
    if (!ks.length || !has(p.conversions)) return null;
    return Math.abs(ks.reduce((n, k) => n + bt[k], 0) - p.conversions) < 0.01 ? ks : null;
  };
  const nestedTypes = p => {
    if (!nestTypes) return '';
    const ks = ownTypes(p);
    if (!ks) return '';
    return `<div style="margin:-2px 0 4px 14px;padding-left:10px;border-left:2px solid var(--line, #e4e1d8);font-size:12.5px;color:var(--muted)">` +
      `made up of ${ks.map(k => `<b style="color:var(--ink);font-weight:600">${num(p.conversions_by_type[k])}</b> ${k.toLowerCase()}`).join(' · ')}</div>`;
  };

  /* one big card: total value + delta, split pills underneath */
  const card = (label, key, fmt, better, extra, pills2) => {
    const val = t && t[key];
    const d   = delta(val, pt && pt[key], better);
    /* Each platform carries its own prior-month value so the pill can show whether
       THAT platform moved. The card total alone hides an offsetting split — Meta up
       and Google down can net to "flat", which reads as nothing happening. */
    const split = [
      { name:'Google', v: g  && g[key],  p: pg && pg[key], src: g  },
      { name:'Meta',   v: mt && mt[key], p: pm && pm[key], src: mt }
    ].filter(s => has(s.v));
    return `<div class="card">
      <div class="card-label">${label}</div>
      <div class="card-value">${has(val) ? fmt(val) : '<span class="na">no data</span>'}</div>
      <div class="card-delta ${d.cls}">${d.str}${extra || ''}</div>
      <div class="split">${split.map(s => {
        const sd = delta(s.v, s.p, better);
        const real = sd.str && sd.str !== '—';
        return `<span class="split-pill"><b>${fmt(s.v)}</b> ${s.name}` +
               (real ? `<i class="split-delta ${sd.cls}">${sd.str}</i>` : '') +
               '</span>' + (key === 'conversions' ? nestedTypes(s.src) : '');
      }).join('')}</div>
      ${nestTypes && key === 'conversions' ? '' : (pills2 || '')}
    </div>`;
  };

  /* OPTIONAL conversion-type split — platforms may carry `conversions_by_type`
     (e.g. {"Bookings": 30, "Enquiries": 4}) and it is summed across them, so a
     clinic can see appointments booked apart from people still just asking.
     Rendered ONLY when the types reconcile to the conversions total: a partial
     split reads as if the unaccounted conversions never happened, which is worse
     than showing no split at all. Absent on every client that doesn't set it. */
  const typePills = () => {
    const acc = {};
    [g, mt].forEach(p => {
      const byType = p && p.conversions_by_type;
      if (byType) for (const k in byType) if (has(byType[k])) acc[k] = (acc[k] || 0) + byType[k];
    });
    const names = Object.keys(acc);
    if (!names.length || !t) return '';
    if (names.reduce((n, k) => n + acc[k], 0) !== t.conversions) return '';
    return `<div class="split">${names.map(k =>
      `<span class="split-pill"><b>${num(acc[k])}</b> ${k}</span>`).join('')}</div>`;
  };

  let targetTag = '';
  if (t && has(t.cpa) && has(DATA.target_cpa)) {
    const under = t.cpa <= DATA.target_cpa;
    targetTag = ` <span class="tag ${under ? 'tag-good' : 'tag-bad'}">${under ? 'under' : 'over'} $${DATA.target_cpa} target</span>`;
  }

  el.innerHTML = '<div class="card-row">' +
    card('Conversions',         'conversions', num,  true,  '', typePills()) +
    card('Cost per conversion', 'cpa',         aud2, false, targetTag) +
    card('Spend',               'spend',       aud,  null)  +
    '</div>' +
    /* Optional plain-English line under the paid cards, set per month as
       `paid_note` in that client's data.json. Same contract as `organic_note`:
       opt-in, absent everywhere else, and never a cause we haven't verified. */
    (m.paid_note ? `<div class="table-note">${m.paid_note}</div>` : '') +
    campaignTypesTable(m, prev) + servicesTable(m, prev);
}

/* Optional breakdown inside the Paid Advertising card (DATA month key `campaign_types`:
   [{name, conversions, spend, cpa}]). For clients running different campaign types
   (e.g. website bookings vs lead forms) whose cost per result differs on purpose, so
   one blended figure hides what each is doing. Absent = renders nothing. Each row's
   change is against the same-named row last month. */
function campaignTypesTable(m, prev) {
  const rows = m.campaign_types;
  if (!rows || !rows.length) return '';
  const pBy = {};
  ((prev && prev.campaign_types) || []).forEach(r => pBy[r.name] = r);
  const chg = (v, p, better) => {
    const d = delta(v, p, better);
    const none = d.str === '—';
    return `<span class="${none ? '' : d.cls}" style="display:inline-block;width:66px;text-align:left;margin-left:8px;font-size:11px">${none ? '' : d.str}</span>`;
  };
  const cell = (v, fmt, p, better) => '<span style="display:inline-block;min-width:66px;text-align:right">' + (has(v) ? fmt(v) : '—') + '</span>' + chg(v, p, better);
  const body = rows.map(r => {
    const p = pBy[r.name] || {};
    return `<tr><td>${r.name}</td>
      <td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${cell(r.conversions, num, p.conversions, true)}</td>
      <td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${cell(r.cpa, aud2, p.cpa, false)}</td>
      <td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${cell(r.spend, aud, p.spend, null)}</td></tr>`;
  }).join('');
  const sum = (arr, k) => arr.reduce((t, r) => t + (r[k] || 0), 0);
  const tc = sum(rows, 'conversions'), ts = sum(rows, 'spend');
  return `<table class="tbl" style="margin-top:20px"><thead><tr><th>Campaign type (Meta)</th>
      <th class="r" style="width:180px;padding-left:8px;padding-right:16px">Conversions</th><th class="r" style="width:180px;padding-left:8px;padding-right:16px">Cost per</th><th class="r" style="width:180px;padding-left:8px;padding-right:16px">Spend</th></tr></thead>
    <tbody>${body}
      <tr style="font-weight:600"><td>Meta total</td><td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${num(tc)}</td>
      <td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${tc > 0 ? aud2(ts / tc) : '—'}</td><td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${aud(ts)}</td></tr>
    </tbody></table>`;
}

/* ─── 1b. PAID BY SERVICE — optional. Multi-service clinics (e.g. a clinic running
   Chiro/Physio/Podiatry as separate campaigns) get a per-service breakdown under the
   account-wide Paid card. Hidden entirely for clients without a `services` block —
   the section div exists in every client's shell so the shared JS never hits a
   missing element, but stays display:none until data shows up. ─── */
function renderServices(m, prev) {
  /* The per-service breakdown now lives INSIDE the Paid Advertising card
     (servicesTable, called from renderPaid). The old standalone "By Service"
     section stays hidden so clients whose shell still has it show nothing twice. */
  const wrap = document.getElementById('services-section');
  const el   = document.getElementById('services');
  if (wrap) wrap.style.display = 'none';
  if (el) el.innerHTML = '';
}

function servicesTable(m, prev) {
  const services = m.services, pServices = prev && prev.services;
  if (!services || !Object.keys(services).length) return '';

  const tot = (a, b) => {
    if (!a && !b) return null;
    const spend = (a && a.spend || 0) + (b && b.spend || 0);
    const conv  = (a && a.conversions || 0) + (b && b.conversions || 0);
    return { spend, conversions: conv, cpa: conv > 0 ? spend / conv : null };
  };

  /* COMPACT TABLE (was one card trio per service, which ran to a full screen for three
     services). One bold row per service, then a quiet Google row and Meta row beneath
     it, so each platform's own month-on-month change is still visible. */
  const chg = (v, p, better) => {
    const d = delta(v, p, better);
    const none = d.str === '—';
    return `<span class="${none ? '' : d.cls}" style="display:inline-block;width:66px;text-align:left;margin-left:8px;font-size:11px">${none ? '' : d.str}</span>`;
  };
  const cpaOf = o => has(o.cpa) ? o.cpa : (o.conversions > 0 ? o.spend / o.conversions : null);
  const val = (v, fmt, p, better) => '<span style="display:inline-block;min-width:66px;text-align:right">' + (has(v) ? fmt(v) : '—') + '</span>' + chg(v, p, better);
  const line = (label, o, po, head) => `<tr${head ? ' style="font-weight:600"' : ''}>
      <td${head ? '' : ' style="padding-left:40px;color:var(--muted);font-size:13px"'}>${label}</td>
      <td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${val(o.conversions, num, po && po.conversions, true)}</td>
      <td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${val(cpaOf(o), aud2, po && cpaOf(po), false)}</td>
      <td class="r" style="white-space:nowrap;padding-left:8px;padding-right:16px">${val(o.spend, aud, po && po.spend, null)}</td></tr>`;
  const rows = Object.keys(services).map(name => {
    const svc  = services[name];
    const psvc = pServices && pServices[name];
    const g = svc.google_ads, mt = svc.meta_ads;
    const pg = psvc && psvc.google_ads, pm = psvc && psvc.meta_ads;
    const t = tot(g, mt), pt = tot(pg, pm);
    if (!t) return '';
    return line(name, t, pt, true) +
           (g  ? line('Google', g,  pg, false) : '') +
           (mt ? line('Meta',   mt, pm, false) : '');
  }).filter(Boolean).join(
    // blank spacer row between services so each block reads as its own group
    '<tr><td colspan="4" style="padding:7px 0;border-bottom:none"></td></tr>');
  return `<table class="tbl" style="margin-top:20px"><thead><tr><th>${(DATA && DATA.services_label) || 'Service'}</th>
      <th class="r" style="width:180px;padding-left:8px;padding-right:16px">Conversions</th><th class="r" style="width:180px;padding-left:8px;padding-right:16px">Cost per</th><th class="r" style="width:180px;padding-left:8px;padding-right:16px">Spend</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

/* ─── 1c. AD SPEND BREAKDOWN — optional (DATA month key `spend_breakdown`). Sits directly
   under the Paid Advertising panel: where the month's budget went, per platform and per
   campaign, each platform behind its own dropdown so it costs two rows until opened.
   For a client whose account mixes campaigns we manage with ones we don't (Google
   `groups`), so they can reconcile the card charge without reading it as our result.
   Absent = renders nothing, so only the months that carry the key ever show it.
   The section and its styles are created here rather than in the page shell + dash.css:
   every client's shell is identical, and this way the feature ships in one file. ─── */
function renderSpendBreakdown(m) {
  const paid = document.getElementById('paid');
  const anchor = paid && paid.closest('.panel');
  if (!anchor) return;
  let wrap = document.getElementById('spend-breakdown-section');
  const sb = m.spend_breakdown;
  if (!sb || (!sb.google && !sb.meta)) { if (wrap) wrap.style.display = 'none'; return; }

  if (!wrap) {
    const css = document.createElement('style');
    css.textContent = `
      .sb-drop-panel { margin-top:12px; }
      .sb-drop { display:flex; align-items:center; gap:14px; padding:16px 24px; cursor:pointer; list-style:none; }
      .sb-drop::-webkit-details-marker { display:none; }
      .sb-drop:hover { background:var(--hover); }
      .sb-drop:focus-visible { outline:2px solid var(--gold); outline-offset:-2px; }
      .sb-name { font-size:15px; font-weight:600; flex:1; min-width:0; }
      .sb-name span, .sb-total span { display:block; font-size:12.5px; font-weight:400; color:var(--muted); }
      .sb-total { font-size:17px; font-weight:600; font-variant-numeric:tabular-nums; text-align:right; }
      .sb-chev { width:10px; height:10px; border-right:2px solid var(--muted); border-bottom:2px solid var(--muted);
                 transform:rotate(45deg); transition:transform .2s ease; flex:none; margin:0 4px 4px 2px; }
      details[open] > .sb-drop .sb-chev { transform:rotate(-135deg); margin-bottom:-4px; }
      details[open] > .sb-drop { border-bottom:1px solid var(--line); }
      .sb-scroll { overflow-x:auto; }
      .sb-tbl { table-layout:auto; min-width:520px; }
      .sb-tbl th.r, .sb-tbl td.r { width:auto; white-space:nowrap; }
      .sb-tbl .sb-group td { background:var(--hover); font-size:11px; font-weight:600; text-transform:uppercase;
                             letter-spacing:.05em; color:var(--muted); padding-top:9px; padding-bottom:9px; }
      .sb-tbl .sb-sub td { font-weight:600; }
      .sb-tbl .sb-grand td { font-weight:600; font-size:15px; border-top:2px solid var(--ink); }
      .sb-lead { color:var(--muted); font-size:14px; margin:-4px 0 14px; }
      @media (prefers-reduced-motion:reduce) { .sb-chev { transition:none; } }`;
    document.head.appendChild(css);
    wrap = document.createElement('div');
    wrap.id = 'spend-breakdown-section';
    anchor.insertAdjacentElement('afterend', wrap);
  }
  wrap.style.display = '';

  const sum  = (arr, k) => arr.reduce((t, r) => t + (r[k] || 0), 0);
  /* cents AND thousands separators — the global aud2 has no separators, which is fine
     for a $33.49 cost per conversion but reads badly on a $1,535.47 spend line */
  const aud2 = n => '$' + n.toLocaleString('en-AU', { minimumFractionDigits:2, maximumFractionDigits:2 });
  const dec1 = n => n.toFixed(1);
  const per  = (spend, n) => n > 0 ? aud2(spend / n) : '—';
  const row  = (cls, label, spend, n, fmtN) => `<tr${cls ? ` class="${cls}"` : ''}>
      <td${cls ? '' : ' class="kw"'}>${label}</td><td class="r">${aud2(spend)}</td>
      <td class="r">${fmtN(n)}</td><td class="r">${per(spend, n)}</td></tr>`;
  const drop = (name, sub, total, totalSub, head, body, note) => `<details class="panel sb-drop-panel">
      <summary class="sb-drop">
        <div class="sb-name">${name}<span>${sub}</span></div>
        <div class="sb-total">${aud2(total)}<span>${totalSub}</span></div>
        <i class="sb-chev" aria-hidden="true"></i>
      </summary>
      <div class="sb-scroll"><table class="tbl sb-tbl">
        <thead><tr><th>Campaign</th><th class="r">Spend</th><th class="r">${head[0]}</th><th class="r">${head[1]}</th></tr></thead>
        <tbody>${body}</tbody></table></div>
      ${note ? `<div class="table-note">${note}</div>` : ''}
    </details>`;
  const count = n => n + (n === 1 ? ' campaign' : ' campaigns');

  let gSpend = null, mSpend = null, gHTML = '', mHTML = '';

  if (sb.google) {
    const groups = sb.google.groups || [];
    const all = groups.reduce((a, g) => a.concat(g.campaigns || []), []);
    const gConv = sum(all, 'conversions');
    gSpend = sum(all, 'spend');
    const body = groups.map(g => {
      const c = g.campaigns || [];
      return `<tr class="sb-group"><td colspan="4">${g.label}</td></tr>` +
        c.map(r => row('', r.name, r.spend, r.conversions, dec1)).join('') +
        row('sb-sub', g.subtotal_label || 'Subtotal', sum(c, 'spend'), sum(c, 'conversions'), dec1);
    }).join('') + row('sb-grand', 'Google Ads total', gSpend, gConv, dec1);
    gHTML = drop('Google Ads', count(all.length), gSpend, dec1(gConv) + ' conversions',
                 ['Conversions', 'Cost per conversion'], body, sb.google.note);
  }

  if (sb.meta) {
    const c = sb.meta.campaigns || [];
    const res = sum(c, 'results');
    const rl = sb.meta.result_label || 'Results';
    mSpend = sum(c, 'spend');
    const body = c.map(r => row('', r.name, r.spend, r.results, num)).join('') +
                 row('sb-grand', 'Meta Ads total', mSpend, res, num);
    mHTML = drop('Meta Ads', 'Facebook + Instagram, ' + count(c.length), mSpend,
                 num(res) + ' ' + rl.toLowerCase(), [rl, sb.meta.cost_label || 'Cost per result'],
                 body, sb.meta.note);
  }

  const card = (label, v, sub) => `<div class="card">
      <div class="card-label">${label}</div>
      <div class="card-value">${aud2(v)}</div>
      <div class="card-delta delta-flat">${sub}</div></div>`;
  wrap.innerHTML = '<div class="section-label">Ad Spend Breakdown</div>' +
    (sb.intro ? `<p class="sb-lead">${sb.intro}</p>` : '') +
    '<div class="panel"><div class="card-row">' +
      card('Total ad spend', (gSpend || 0) + (mSpend || 0),
           has(gSpend) && has(mSpend) ? 'Google + Meta' : has(gSpend) ? 'Google' : 'Meta') +
      (has(gSpend) ? card('Google Ads', gSpend, count(sb.google.groups.reduce((n, g) => n + (g.campaigns || []).length, 0))) : '') +
      (has(mSpend) ? card('Meta Ads', mSpend, count((sb.meta.campaigns || []).length)) : '') +
    '</div></div>' + gHTML + mHTML;
}

/* ─── 1c. ENQUIRY LOG — optional, per month `enquiry_log`:
   { calls: [{date:"YYYY-MM-DD", time:"HH:MM" (24h, clinic time), duration_s:int|null,
              counted:bool, via:"Call button on ad"}],
     leads: [{date:"YYYY-MM-DD", time_window:"7am to 8am", type:"Online booking"}],
     timezone_label:"Pacific", call_rule:"…", leads_note:"…", note:"…" }
   Absent = renders nothing, so no other client changes. Built here (not in the shell)
   for the same reason as the spend breakdown: the feature ships in one file. ─── */
function renderEnquiryLog(m) {
  const paid = document.getElementById('paid');
  const anchor = paid && paid.closest('.panel');
  if (!anchor) return;
  let wrap = document.getElementById('enquiry-log-section');
  const log = m.enquiry_log;
  if (!log || (!(log.calls || []).length && !(log.leads || []).length)) {
    if (wrap) wrap.style.display = 'none'; return;
  }
  if (!wrap) {
    const css = document.createElement('style');
    css.textContent = `
      .el-panel { margin-top:12px; }
      .el-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:baseline;
                 gap:4px 16px; padding:18px 24px 6px; }
      .el-head h3 { margin:0; font-size:15px; font-weight:600; }
      .el-head span { font-size:12.5px; color:var(--muted); }
      .el-scroll { overflow-x:auto; }
      .el-tbl { table-layout:auto; min-width:560px; }
      .el-tbl td, .el-tbl th { white-space:nowrap; }
      .el-tbl td.d { font-weight:500; }
      .el-tbl td.m { color:var(--muted); }
      .el-badge { display:inline-block; padding:3px 10px; border-radius:999px; font-size:12.5px; font-weight:600; }
      .el-yes { background:var(--good); color:#fff; }
      .el-no  { background:var(--hover); color:var(--muted); border:1px solid var(--line); }
      .el-type { background:#E6F2EC; color:#145C3B; }`;
    document.head.appendChild(css);
    wrap = document.createElement('div');
    wrap.id = 'enquiry-log-section';
    const sb = document.getElementById('spend-breakdown-section');
    (sb || anchor).insertAdjacentElement('afterend', wrap);
  }
  wrap.style.display = '';

  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const day = iso => {
    const [y, mo, d] = iso.split('-').map(Number);
    return DAYS[new Date(y, mo - 1, d).getDay()] + ' ' + String(d).padStart(2, '0') + '/' + String(mo).padStart(2, '0');
  };
  const t12 = hm => {
    let [h, mi] = hm.split(':').map(Number);
    const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
    return h + ':' + String(mi).padStart(2, '0') + ap;
  };
  const dur = s => has(s) ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : 'Not recorded';
  const tz = log.timezone_label ? ' (' + log.timezone_label + ')' : '';
  const calls = log.calls || [], leads = log.leads || [];

  const callsHTML = calls.length ? `<div class="panel el-panel">
      <div class="el-head"><h3>Calls from your ads</h3>${log.call_rule ? `<span>${log.call_rule}</span>` : ''}</div>
      <div class="el-scroll"><table class="tbl el-tbl">
        <thead><tr><th>Date</th><th>Time${tz}</th><th>Duration</th><th>Counted</th><th>How they called</th></tr></thead>
        <tbody>${calls.map(c => `<tr><td class="d">${day(c.date)}</td><td>${t12(c.time)}</td>
          <td style="font-variant-numeric:tabular-nums">${dur(c.duration_s)}</td>
          <td><span class="el-badge ${c.counted ? 'el-yes' : 'el-no'}">${c.counted ? 'Enquiry' : 'Under 60s'}</span></td>
          <td class="m">${c.via || ''}</td></tr>`).join('')}</tbody></table></div></div>` : '';

  const leadsHTML = leads.length ? `<div class="panel el-panel">
      <div class="el-head"><h3>Online bookings and form enquiries</h3>${log.leads_note ? `<span>${log.leads_note}</span>` : ''}</div>
      <div class="el-scroll"><table class="tbl el-tbl">
        <thead><tr><th>Date</th><th>Time${tz}</th><th>Type</th></tr></thead>
        <tbody>${leads.map(l => `<tr><td class="d">${day(l.date)}</td><td>${l.time_window || ''}</td>
          <td><span class="el-badge el-type">${l.type}</span></td></tr>`).join('')}</tbody></table></div></div>` : '';

  wrap.innerHTML = '<div class="section-label">Enquiry Log</div>' + callsHTML + leadsHTML +
    (log.note ? `<div class="table-note" style="padding-left:4px">${log.note}</div>` : '');
}

/* ─── 2. WEBSITE (GA4) — three separate panels so traffic, conversions and pages
   don't read as one undifferentiated block ─── */
function renderSite(m, prev) {
  const g = m.ga4, p = prev && prev.ga4;
  const trafficEl = document.getElementById('site-traffic');
  const convEl    = document.getElementById('site-conversions');
  const pagesEl   = document.getElementById('site-pages');
  const convBlock  = document.getElementById('site-conv-block');
  const pagesBlock = document.getElementById('site-pages-block');
  const show = (blk, on) => { if (blk) blk.style.display = on ? '' : 'none'; };

  if (!g) {
    trafficEl.innerHTML = emptyPanel('No website analytics recorded for this month.');
    show(convBlock, false); show(pagesBlock, false);
    return;
  }

  const bigCard = (label, value, d) => `<div class="card">
      <div class="card-label">${label}</div>
      <div class="card-value">${value}</div>
      <div class="card-delta ${d.cls}">${d.str}</div>
    </div>`;

  /* organic traffic lives in the SEO strip, not here — no duplicate */
  trafficEl.innerHTML = '<div class="card-row">' +
    bigCard('Sessions',        has(g.sessions) ? num(g.sessions) : '<span class="na">no data</span>',
            delta(g.sessions, p && p.sessions, true)) +
    bigCard('Conversions',     has(g.conversions) ? num(g.conversions) : '<span class="na">no data</span>',
            delta(g.conversions, p && p.conversions, true)) +
    bigCard('Engagement rate', has(g.engagement_rate) ? (g.engagement_rate * 100).toFixed(1) + '%'
                                                      : '<span class="na">no data</span>',
            delta(g.engagement_rate, p && p.engagement_rate, true)) +
    '</div>' +
    /* Optional plain-English line under the traffic cards, set per month as
       `traffic_note` in that client's data.json. Same contract as `organic_note`:
       purely additive, absent on every other client. Sessions and conversions
       moving together usually means a spend change, not a website problem — say
       which, because a red arrow with no explanation reads as bad news either way.
       Never assert a cause we have not established. */
    (m.traffic_note ? `<div class="table-note">${m.traffic_note}</div>` : '');

  /* comparison column: match rows to last month by name */
  const cmp = (val, prevVal, better) => {
    const d = delta(val, prevVal, better);
    return `<td class="r"><span class="${d.cls}">${d.str}</span></td>`;
  };

  const hasConv = g.conversion_breakdown && g.conversion_breakdown.length;
  show(convBlock, hasConv);
  if (hasConv) {
    const prevBy = {};
    ((p && p.conversion_breakdown) || []).forEach(c => prevBy[c.name] = c.value);
    convEl.innerHTML = '<table class="tbl"><thead><tr><th>Conversion type</th>' +
           '<th class="r">Count</th><th class="r">vs last month</th></tr></thead><tbody>' +
      g.conversion_breakdown.map(c =>
        `<tr><td>${c.name}</td><td class="r">${num(c.value)}</td>` +
        cmp(c.value, prevBy[c.name], true) + '</tr>').join('') +
      '</tbody></table>';
  }

  /* traffic_by_channel is kept in data.json for AM diagnostics but deliberately NOT
     rendered — it isn't actionable for a client, and GA4's "Unassigned" / "Paid Other"
     buckets are attribution artefacts that invite questions with no good answer. */

  const hasPages = g.top_pages && g.top_pages.length;
  show(pagesBlock, hasPages);
  if (hasPages) {
    const prevPages = {};
    ((p && p.top_pages) || []).forEach(x => prevPages[x.page] = x.views);
    pagesEl.innerHTML = '<table class="tbl"><thead><tr><th>Page</th>' +
           '<th class="r">Views</th><th class="r">vs last month</th></tr></thead><tbody>' +
      g.top_pages.slice(0, 10).map(pg =>
        `<tr><td class="page-path">${pg.page}</td><td class="r">${num(pg.views)}</td>` +
        cmp(pg.views, prevPages[pg.page], true) + '</tr>').join('') +
      '</tbody></table>';
  }

  renderGeoReferrals(m, prev);
}

/* Optional Website sub-blocks: where visitors are (ga4.locations) and which other
   sites sent them (ga4.referrals, the top 20 sites over a rolling 6 months ending that month). Each block only shows when the month carries
   that list AND the client's shell has the matching div, so every other client is
   untouched. Conversions are session-based, on the same basis as ga4.conversions. */
function renderGeoReferrals(m, prev) {
  const g = m.ga4 || {}, p = (prev && prev.ga4) || {};
  const block = (blockId, elId, rows, prevRows, keyName, label, fmtKey, noCmp, limit) => {
    const blk = document.getElementById(blockId), el = document.getElementById(elId);
    if (!blk || !el) return;
    if (!rows || !rows.length) { blk.style.display = 'none'; return; }
    blk.style.display = '';
    const prevBy = {};
    (prevRows || []).forEach(r => prevBy[r[keyName]] = r.sessions);
    /* conversions are null when we couldn't verify the client's conversion events;
       hide the column outright rather than print a column of "no data" */
    const hasConv = rows.some(r => has(r.conversions));
    const extra = limit && rows.length > limit ? rows.length - limit : 0;
    el.innerHTML = `<table class="tbl"><thead><tr><th>${label}</th>` +
      '<th class="r">Sessions</th>' + (hasConv ? '<th class="r">Conversions</th>' : '') +
      (noCmp ? '' : '<th class="r">vs last month</th>') + '</tr></thead><tbody>' +
      rows.map((r, i) => {
        const d = delta(r.sessions, prevBy[r[keyName]], true);
        return `<tr${extra && i >= limit ? ' class="geo-more" style="display:none"' : ''}>` +
          `<td${fmtKey ? ' class="page-path"' : ''}>${r[keyName]}</td>` +
          `<td class="r">${num(r.sessions)}</td>` +
          (hasConv ? `<td class="r">${has(r.conversions) ? num(r.conversions) : '<span class="na">no data</span>'}</td>` : '') +
          (noCmp ? '' : `<td class="r"><span class="${d.cls}">${d.str}</span></td>`) + '</tr>';
      }).join('') + '</tbody></table>' +
      (extra ? `<div class="table-note"><a href="#" style="color:inherit;text-decoration:underline;font-weight:600" onclick="this.closest('.panel').querySelectorAll('.geo-more')` +
               `.forEach(t => t.style.display = ''); this.parentNode.remove(); return false;">` +
               `Show all ${rows.length} websites</a></div>` : '');
  };
  block('site-locations-block', 'site-locations', g.locations, p.locations, 'city', 'City', false);
  /* referrals are a rolling 6-month total (low volume per month), so a
     month-on-month column would compare overlapping windows — leave it off */
  block('site-referrals-block', 'site-referrals', g.referrals, null, 'source', 'Website', true, true);
}

/* ─── 3. SEO ─── */
function renderSeo(m, prev) {
  const o = m.organic, po = prev && prev.organic;
  const s = m.search, ps = prev && prev.search;
  const el = document.getElementById('organic');

  if (!o && !s) {
    el.innerHTML = emptyPanel('No organic search data recorded for this month.');
  } else {
    /* keywords_ranking = total organic keywords the site ranks for (SE Ranking domain
       index). Only shown when captured for that month — it's a live snapshot, so never
       backfill an older month with today's figure. */
    const kw = s && s.keywords_ranking, pkw = ps && ps.keywords_ranking;
    /* A tile with no source is HIDDEN, not dashed. Three of these come only from
       Search Console, and a client we have no GSC access for was rendering a row of
       em-dashes that read as broken rather than as absent. Where SE Ranking holds a
       genuine equivalent it gets its OWN tile and its own label — never the GSC
       label, because "Avg. position" from tracked keywords and from Search Console
       are different measures and must not be read as the same number. */
    const tile = (label, val, d, note) => has(val) ? kpiHTML(label, val, d, note) : '';
    el.innerHTML = '<div class="kpi-row strip">' +
      tile('Organic sessions', (o && has(o.sessions)) ? num(o.sessions) : null,
              delta(o && o.sessions, po && po.sessions, true)) +
      tile('Search impressions', (s && has(s.impressions)) ? num(s.impressions) : null,
              delta(s && s.impressions, ps && ps.impressions, true)) +
      /* lower position number = better, so this delta is inverted */
      tile('Avg. position', (s && has(s.avg_position)) ? s.avg_position.toFixed(1) : null,
              delta(s && s.avg_position, ps && ps.avg_position, false)) +
      tile('Avg. position (tracked)',
              (s && has(s.avg_position_tracked)) ? s.avg_position_tracked.toFixed(1) : null,
              delta(s && s.avg_position_tracked, ps && ps.avg_position_tracked, false),
              'across tracked keywords') +
      (has(kw) ? kpiHTML('Keywords ranking', num(kw), delta(kw, pkw, true),
              (s && has(s.keywords_top10)) ? `${num(s.keywords_top10)} in top 10` : '') : '') +
      tile('Pages ranking', (s && has(s.ranked_pages)) ? num(s.ranked_pages) : null,
              delta(s && s.ranked_pages, ps && ps.ranked_pages, true)) +
      tile('Pages indexed', (s && has(s.pages_indexed)) ? num(s.pages_indexed) : null,
              delta(s && s.pages_indexed, ps && ps.pages_indexed, true), 'in Google') +
      '</div>' +
      /* Optional plain-English line under the SEO strip, set per month as
         `organic_note` in that client's data.json. Purely additive and opt-in:
         absent on every other client, so their pages render exactly as before.
         Use it to say WHERE a movement sits — which page, which share of the
         total. Never to assert a CAUSE we have not proven; an unexplained
         movement is a question, and saying so is more trustworthy than a
         tidy story that turns out to be wrong. */
      (m.organic_note ? `<div class="table-note">${m.organic_note}</div>` : '');
  }

  /* Which keywords make the cut. A keyword earns its place by RANKING WELL,
     GAINING GROUND, HOLDING a respectable position, or being a NEW WIN —
     never by dropping. Drops are still shown honestly on keywords that
     qualified some other way, we just never surface a keyword because it fell.

     Any gain counts, not just a big one: a keyword that climbed a single spot
     is progress worth showing, while the "big jump" tag stays at >= JUMP so
     the standout movers still read as standouts.

     HELD_POS extends the range down to #30 so steady mid-page commercial terms
     appear, but only where they did NOT fall — otherwise widening the range
     would smuggle decliners onto the page through the back door, which is the
     one thing this rule exists to prevent. */
  const kwEl   = document.getElementById('rankings');
  /* PER-CLIENT OPT-IN (DATA.rankings_gsc_primary). The rank tracker does one robot
     search from one fixed postcode on one day; Search Console averages every real
     search the site appeared in across the month. Where Google has enough data
     (>= 10 impressions) its average becomes the Position, tagged `avg`, and the
     movement compares against that keyword's Search Console average the month
     before (gsc_prev_position on the row, else the prior month's gsc_position).
     The tracker fills in only where Search Console has nothing. */
  /* true = every row; an array of location names = only those locations (e.g. keep
     the tracker for a suburb postcode where the searcher's spot matters). */
  const gscPrimaryCfg = DATA && DATA.rankings_gsc_primary;
  const gscPrimary = !!gscPrimaryCfg;
  const usesGsc = r => Array.isArray(gscPrimaryCfg)
    ? gscPrimaryCfg.indexOf(r.location) !== -1 : gscPrimary;
  const prevGsc = {};
  ((prev && prev.rankings) || []).forEach(r => {
    if (has(r.gsc_position) && (r.gsc_impressions || 0) >= 10)
      prevGsc[r.keyword + '|' + (r.location || '')] = r.gsc_position;
  });
  const tracked = (m.rankings || []).map(r => {
    if (!usesGsc(r) || !has(r.gsc_position) || (r.gsc_impressions || 0) < 10) return r;
    const pos = Math.max(1, Math.round(r.gsc_position));
    const was = has(r.gsc_prev_position) ? r.gsc_prev_position
              : prevGsc[r.keyword + '|' + (r.location || '')];
    return Object.assign({}, r, { position: pos, _avg: true, is_new: false,
      movement: has(was) ? Math.round(was) - pos : null });
  });
  const all     = tracked.filter(r => has(r.position) && r.position > 0);

  /* PER-CLIENT OPT-IN (DATA.rankings_show_all, set in that client's data.json).
     When on, the panel lists EVERY tracked keyword a page at a time instead of the
     curated slice below — including the ones that fell and the ones holding no
     top-100 position at all. Absent or false keeps the original behaviour, which
     is what every other client's dashboard still renders. Only turn it on for a
     client who has agreed to see the full list: on most accounts a third or more
     of tracked keywords do not rank yet, and a wall of "Not in top 100" reads as
     failure rather than as scope. */
  const showAll = !!(DATA && DATA.rankings_show_all);

  if (!tracked.length || (!showAll && !all.length)) {
    kwEl.innerHTML = emptyPanel('No keyword ranking data recorded for this month.');
    return;
  }

  /* FACETS — opt-in per client via DATA.rankings_facets. When on, rankings that
     carry `location` (a postcode/clinic) or `cluster` (a service group) get a row
     of filter chips each. Deliberately NOT auto-detected off the fields alone:
     a client can carry cluster tags for reporting without wanting the filter on
     their page, so switching it on stays a decision, not a side effect. */
  const showFacets = !!(DATA && DATA.rankings_facets);
  /* Label for the location chip row. Defaults to 'Postcode' (Elite HP tracks by
     postcode); clients tracking suburbs or clinics override via facet_labels. */
  const LOC_LABEL = (DATA && DATA.facet_labels && DATA.facet_labels.location) || 'Postcode';
  /* Label for the cluster chip row. Defaults to 'Service' (a dental or allied-health
     clinic groups keywords by treatment); clients grouping by topic or programme
     type override via facet_labels.cluster. */
  const CLU_LABEL = (DATA && DATA.facet_labels && DATA.facet_labels.cluster) || 'Service';
  const facetVals = key => !showFacets ? []
    : [...new Set(tracked.map(r => r[key]).filter(Boolean))].sort();
  const locs = facetVals('location'), clusters = facetVals('cluster');
  /* A term tracked in more than one location yields one row per location, which
     reads as a duplicate while the location chip is on ALL. Tag just those rows
     with their location so two different positions for one term make sense. */
  const seenIn = new Map();
  tracked.forEach(r => {
    if (!r.location) return;
    if (!seenIn.has(r.keyword)) seenIn.set(r.keyword, new Set());
    seenIn.get(r.keyword).add(r.location);
  });
  const multiLoc = new Set([...seenIn].filter(([, s]) => s.size > 1).map(([k]) => k));
  if (KW_LOC !== KW_ALL && !locs.includes(KW_LOC))         KW_LOC = KW_ALL;
  if (KW_CLUSTER !== KW_ALL && !clusters.includes(KW_CLUSTER)) KW_CLUSTER = KW_ALL;

  const inFacet = r => (KW_LOC === KW_ALL || r.location === KW_LOC)
                    && (KW_CLUSTER === KW_ALL || r.cluster === KW_CLUSTER);
  const scoped = (locs.length || clusters.length) ? tracked.filter(inFacet) : tracked;

  const JUMP = 3, GAIN = 1, TOP = 3, GOOD_POS = 10, HELD_POS = 30,
        MIN_VOL = 50, NEW_POS = 20, MAX_ROWS = 14, PAGE_SIZE = 15;
  const fell = r => has(r.movement) && r.movement < 0;
  const qualifies = r =>
       (has(r.movement) && r.movement >= GAIN)                       // gained ground, however small
    || (r.position <= TOP)                                           // top 3, any volume
    || (r.position <= GOOD_POS && (r.volume || 0) >= MIN_VOL)        // ranks well on a commercial term
    || (r.position <= HELD_POS && (r.volume || 0) >= MIN_VOL && !fell(r))  // holding a respectable spot
    || (r.is_new && r.position <= NEW_POS);                          // new win worth showing

  /* PER-CLIENT OPT-IN (DATA.rankings_sort, set in that client's data.json).
     'position' orders purely by best standing, so a keyword sitting at #1 leads the
     table instead of falling below a #30 that happened to jump. Meant to pair with
     rankings_show_all: "jumps lead" is right for a curated highlights list, but on a
     full list of every tracked term it reads as a broken sort. Absent or any other
     value keeps the original highlights-first ordering every other client renders. */
  const sortByPosition = !!(DATA && DATA.rankings_sort === 'position');
  /* PER-CLIENT OPT-IN (DATA.rankings_gsc). Adds Search Console impressions and
     clicks beside each tracked keyword. Counts, never averages: GSC's average
     position is computed only over the searches where the site actually appeared,
     so publishing it as "Position" reads as "we rank 10th" for a term the client
     surfaces on a fraction of searches. It is shown ONLY on rows the tracker finds
     nowhere, as a muted "seen at ~#n" under Not in top 100, where the impression
     count sitting next to it supplies the missing context. */
  const showGsc = !!(DATA && DATA.rankings_gsc);
  /* PER-CLIENT OPT-IN (DATA.rankings_gsc_fallback). Where the rank tracker finds
     the site nowhere in the top 100 but Search Console recorded real impressions,
     show Google's own average position instead of "Not in top 100" — which is
     flatly untrue for a term Google served at #12. The two are different
     measurements (the tracker checks one localised results page; GSC averages
     only the searches where the site actually appeared), so a GSC-derived figure
     is tagged `avg` and the impression count sits beside it as the missing
     denominator. Requires rankings_gsc for those columns to be present. */
  /* Independent of rankings_gsc: the fallback fills the Position cell, the columns
     are a separate display choice, and a client can want the truer position without
     the extra columns. Both read the same gsc_* fields on each ranking row. */
  const gscFallback = !!(DATA && DATA.rankings_gsc_fallback);
  /* Tracker position if there is one, else the GSC average where impressions back
     it up. Drives both the Position cell and the sort, so a term Google shows at
     #12 sorts among the ranked rows rather than sinking to the bottom. */
  /* Floor on impressions before a GSC average counts as a position. An average over
     one or two appearances is not a ranking: without this, a term seen twice all month
     surfaces as "#1 avg" at the top of the client's table, above a genuine #1 held on
     hundreds of impressions. Below the floor the row stays "Not in top 100". */
  const MIN_GSC_IMPR = 10;
  const gscPos = r => (gscFallback && !(has(r.position) && r.position > 0)
                       && has(r.gsc_position) && (r.gsc_impressions || 0) >= MIN_GSC_IMPR)
                       ? Math.round(r.gsc_position) : null;
  const effPos = r => (has(r.position) && r.position > 0) ? r.position : gscPos(r);

  const byStanding = (a, b) => {
    if (!sortByPosition) {
      const am = (has(a.movement) && a.movement >= JUMP) ? 1 : 0;
      const bm = (has(b.movement) && b.movement >= JUMP) ? 1 : 0;
      if (am !== bm) return bm - am;            // jumps lead
    }
    return (effPos(a) || 1e6) - (effPos(b) || 1e6);   // then best standing
  };

  const ranked = scoped.filter(r => has(r.position) && r.position > 0);
  /* Rows carrying a position from EITHER source. With the fallback off this is just
     `ranked`, so every other client's counts and ordering are unchanged. */
  const placed = scoped.filter(r => effPos(r));

  let rows, note;
  if (showAll) {
    /* Terms holding a position first, best standing first, then everything appearing
       nowhere — biggest search volume first, so the most valuable gaps read first. */
    const unranked = scoped.filter(r => !effPos(r))
                           .sort((a, b) => (b.volume || 0) - (a.volume || 0));
    rows = placed.slice().sort(byStanding).concat(unranked);
    const scope = (KW_LOC === KW_ALL && KW_CLUSTER === KW_ALL)
      ? 'keywords we track for you'
      : `keywords in ${[KW_CLUSTER !== KW_ALL ? KW_CLUSTER : null,
                        KW_LOC !== KW_ALL ? KW_LOC : null].filter(Boolean).join(' · ')}`;
    /* PER-CLIENT OPT-IN (DATA.rankings_hide_note): drops the "N keywords we track /
       N hold a position" footer. Absent or false keeps it for every other client. */
    note = (DATA && DATA.rankings_hide_note) ? '' : `<strong>${rows.length}</strong> ${scope}. ` +
           `<strong>${placed.length}</strong> currently hold a position in Google's top 100.` +
           (gscPrimary ? ` Positions tagged <span class="tag tag-avg">avg</span> are Google's own average
                from Search Console across every search you appeared in this month` +
                (Array.isArray(gscPrimaryCfg) ? ` (${gscPrimaryCfg.join(', ')}); other locations show our local rank check.` : '.') :
            gscFallback && placed.length > ranked.length
             ? ` Positions tagged <span class="tag tag-avg">avg</span> come from Search Console —
                Google's own average across the searches you appeared in.` : '');
  } else {
    /* PER-CLIENT OPT-IN (DATA.rankings_show_ranked, set in that client's data.json).
       Shows EVERY keyword holding a top-100 position, while still hiding the ones
       that rank nowhere. The default `qualifies` filter is tuned for a highlights
       card: it drops anything that slipped or sits past #30, which on a soft month
       can leave a single row and read as though tracking is broken rather than as
       a quiet month. Absent or false keeps the curated behaviour every other client
       renders. Use it where a client wants the honest ranked list without the wall
       of "Not in top 100" that rankings_show_all brings. */
    const showRanked = !!(DATA && DATA.rankings_show_ranked);
    rows = (showRanked ? ranked.slice() : ranked.filter(qualifies))
             .sort(byStanding).slice(0, MAX_ROWS);
    const hidden = ranked.length - rows.length;
    note = hidden > 0 ? `Showing ${rows.length} of ${ranked.length} ranking keywords —
       top positions, biggest movers and new entries.` : '';
  }

  /* Volume drives WHICH keywords qualify above, but is deliberately not displayed —
     reported local search volumes badly understate reality (SE Ranking has
     "gladesville podiatrist" at 0/mo), so showing them undersells a #1 ranking. */
  const rowHTML = r => {
    const isRanked = has(r.position) && r.position > 0;
    const jumped   = isRanked && has(r.movement) && r.movement >= JUMP;
    let mv = '<span class="mv-flat">—</span>';
    if (isRanked) {
      if (r.is_new)                                  mv = '<span class="tag tag-new">new</span>';
      else if (has(r.movement) && r.movement > 0)    mv = `<span class="mv-up">↑ ${r.movement}</span>`;
      else if (has(r.movement) && r.movement < 0)    mv = `<span class="mv-down">↓ ${Math.abs(r.movement)}</span>`;
    }
    return `<tr class="${jumped ? 'row-jumped' : ''}">
      <td class="kw">${r.keyword}${
        KW_LOC === KW_ALL && r.location && multiLoc.has(r.keyword)
          ? ` <span class="tag tag-loc">${r.location}</span>` : ''
      }${jumped ? ' <span class="tag tag-good">big jump</span>' : ''}</td>
      <td class="r pos">${isRanked ? '#' + r.position + (r._avg ? ' <span class="tag tag-avg">avg</span>' : '')
        : (gscPos(r) ? `#${gscPos(r)} <span class="tag tag-avg">avg</span>`
                     : '<span class="kw-unranked">Not in top 100</span>')}</td>
      <td class="r">${mv}</td>${showGsc ? `
      <td class="r">${has(r.gsc_impressions) ? r.gsc_impressions.toLocaleString() : '—'}</td>
      <td class="r">${has(r.gsc_clicks) ? r.gsc_clicks.toLocaleString() : '—'}</td>` : ''}</tr>`;
  };

  /* Paging is client-side over data already on the page, so "show more" never
     refetches and the month toggle repaints from the top. */
  const chipRow = (label, values, current, kind) => values.length < 2 ? '' :
    `<div class="kw-facet"><span class="kw-facet-label">${label}</span>` +
    [KW_ALL].concat(values).map(v =>
      `<button type="button" class="${v === current ? 'active' : ''}"
         data-kind="${kind}" data-val="${v.replace(/"/g, '&quot;')}">${v}</button>`).join('') +
    '</div>';

  let shown = showAll ? Math.min(PAGE_SIZE, rows.length) : rows.length;
  const paint = () => {
    const left = rows.length - shown;
    kwEl.innerHTML =
      chipRow(LOC_LABEL, locs, KW_LOC, 'loc') +
      chipRow(CLU_LABEL, clusters, KW_CLUSTER, 'cluster') +
      (rows.length
        ? '<table class="tbl"><thead><tr><th>Keyword</th>' +
          '<th class="r">Position</th><th class="r">Movement</th>' +
          (showGsc ? '<th class="r">Impressions</th><th class="r">Clicks</th>' : '') +
          '</tr></thead><tbody>' +
          rows.slice(0, shown).map(rowHTML).join('') + '</tbody></table>' +
          (note ? `<div class="table-note">${note}</div>` : '') +
          (left > 0 ? `<div class="kw-more"><button type="button" id="kw-more-btn">` +
                      `Show ${Math.min(PAGE_SIZE, left)} more <span>(${left} to go)</span>` +
                      `</button></div>` : '')
        : '<div class="table-note">No keywords tracked for that combination.</div>');
    const btn = document.getElementById('kw-more-btn');
    if (btn) btn.addEventListener('click', () => { shown += PAGE_SIZE; paint(); });
    kwEl.querySelectorAll('.kw-facet button').forEach(b => {
      b.addEventListener('click', () => {
        if (b.dataset.kind === 'loc') KW_LOC = b.dataset.val;
        else                          KW_CLUSTER = b.dataset.val;
        renderSeo(m, prev);            // re-filter and reset paging to page one
      });
    });
  };
  paint();
}

/* ─── 4. GOOGLE MAPS (Google Business Profile) — a separate surface to the website.
   Search Console cannot see Maps at all, so nothing else on this dashboard covers it. ─── */
function renderMaps(m, prev) {
  const el   = document.getElementById('maps');
  const wrap = document.getElementById('maps-section');
  const g = m.maps, p = prev && prev.maps;

  /* Optional section. Hidden outright when the client has no Business Profile
     tracked — an empty panel reads as work we didn't do. */
  if (!g) { if (wrap) wrap.style.display = 'none'; el.innerHTML = ''; return; }
  if (wrap) wrap.style.display = '';

  /* MULTI-LOCATION — opt-in via maps.locations: [{name, impressions_maps, …, coverage}].
     The combined strip stays on top (the top-level fields are the stored totals), then
     each venue gets its own strip and its own map-pack lines. Last month is matched by
     name, so a venue that is new this month simply shows no deltas. Clients without
     maps.locations render exactly as before. */
  const locs = Array.isArray(g.locations) ? g.locations.filter(l => l && l.name) : [];
  if (!locs.length) { el.innerHTML = mapsBlockHTML(g, p, true); return; }
  const prevLoc = {};
  ((p && p.locations) || []).forEach(l => { if (l && l.name) prevLoc[l.name] = l; });
  const label = t => `<div class="sub-label" style="padding:18px 24px 0;margin:0">${t}</div>`;
  let out = label('All locations') + mapsBlockHTML(g, p, false);
  locs.forEach(l => {
    out += '<div style="border-top:1px solid var(--line)"></div>' + label(l.name) +
           mapsBlockHTML(l, prevLoc[l.name] || null, true);
  });
  el.innerHTML = out;
}

/* One Business Profile strip (+ optional map-pack lines) for a single set of fields:
   either the combined totals or one venue from maps.locations. */
function mapsBlockHTML(g, p, withCoverage) {
  /* VIEWS = Maps-surface + Search-surface impressions, shown as ONE number.
     data.json keeps them separate (the split matters in /seo-deep-dive, where the two
     surfaces routinely move in opposite directions) but the client dashboard must not
     show a second "Search impressions": the SEO strip above already has one from Search
     Console measuring the WEBSITE, an order of magnitude larger. Two same-named numbers
     that don't reconcile is how you lose trust in the whole page.
     Summed only when BOTH are present — a partial sum would understate views and read
     as a drop. */
  const views  = (has(g.impressions_maps) && has(g.impressions_search))
               ? g.impressions_maps + g.impressions_search : null;
  const pviews = (p && has(p.impressions_maps) && has(p.impressions_search))
               ? p.impressions_maps + p.impressions_search : null;

  let out = '<div class="kpi-row strip">' +
    kpiHTML('Views', has(views) ? num(views) : '—', delta(views, pviews, true)) +
    /* Interactions is stored, not summed on the fly, because a month can legitimately
       have one component missing and silently adding nulls would understate the total. */
    kpiHTML('Interactions', has(g.interactions) ? num(g.interactions) : '—',
            delta(g.interactions, p && p.interactions, true)) +
    kpiHTML('Phone calls', has(g.calls) ? num(g.calls) : '—',
            delta(g.calls, p && p.calls, true)) +
    kpiHTML('Website clicks', has(g.website_clicks) ? num(g.website_clicks) : '—',
            delta(g.website_clicks, p && p.website_clicks, true)) +
    /* Reviews: the headline is the running total, but the month's NEW reviews are what
       the clinic actually earned, so they lead the delta slot instead of a percentage.
       A percentage change on a total that only ever grows is noise. */
    kpiHTML('Reviews', has(g.reviews_total) ? num(g.reviews_total) : '—',
            has(g.reviews_new) && g.reviews_new > 0
              ? { cls:'delta-up', str:'+' + num(g.reviews_new) + ' this month' }
              : { cls:'delta-flat', str:'—' }) +
    '</div>';

  /* MAP-PACK COVERAGE, in plain English.
     Google Maps rank is geographic, not a single number: the profile is checked at a
     grid of points across the suburb and can be in the pack at one end and absent at
     the other. So we report the SHARE of the area, never a position.
     Same qualification rule as keyword rankings: a term earns its line by holding real
     coverage or by JUMPING, never by dropping. Nothing qualifying means no line at all,
     which is honest — not a 0% line that reads as a failure report. */
  const cov = (withCoverage ? (g.coverage || []) : []).filter(c =>
    has(c.top3_points) && has(c.grid_points) && c.grid_points > 0);
  if (cov.length) {
    const pct   = c => c.top3_points / c.grid_points;
    const prevC = {};
    ((p && p.coverage) || []).forEach(c => {
      if (has(c.top3_points) && has(c.grid_points) && c.grid_points > 0) prevC[c.keyword] = pct(c);
    });
    const HOLD = 0.20, JUMP = 0.15;
    const rows = cov.filter(c => {
      const now  = pct(c);
      const was  = prevC[c.keyword];
      return now >= HOLD || (has(was) && now - was >= JUMP);
    }).sort((a, b) => pct(b) - pct(a));

    if (rows.length) {
      out += '<div class="notes"><ul>' + rows.map(c => {
        const now = Math.round(pct(c) * 100);
        const was = prevC[c.keyword];
        /* only name the prior figure when it genuinely went up — a hold or a dip
           was rendering as "(up from 98%)" next to 89% */
        const prior = has(was) ? Math.round(was * 100) : null;
        const move = (prior !== null && now > prior) ? ` (up from ${prior}%)` : '';
        return `<li>Showing in the top 3 on Google Maps across <strong>${now}%</strong>
                of your local area for &ldquo;${c.keyword}&rdquo;${move}</li>`;
      }).join('') + '</ul></div>';
    }
  }

  return out;
}

/* ─── SEARCH TERMS — optional (m.search_terms), shown after Keyword Rankings.
   The non-brand service searches (e.g. "physio coorparoo") that brought the most clicks
   that month, straight from Search Console: [{keyword, clinic, clicks, position}].
   Position is GSC's impression-weighted AVERAGE across all searchers, so it's labelled
   as such and never mixed into the rank-tracker table above. Movement compares against
   the same keyword in last month's search_terms; absent there = a dash, never a guess.
   Only renders on a page whose shell carries #search-terms-section. ─── */
function renderSearchTerms(m, prev) {
  const wrap = document.getElementById('search-terms-section');
  const el   = document.getElementById('search-terms');
  if (!wrap || !el) return;
  const rows = (m.search_terms || []).filter(r => has(r.clicks));
  if (!rows.length) { wrap.style.display = 'none'; el.innerHTML = ''; return; }
  wrap.style.display = '';
  const prevPos = {};
  ((prev && prev.search_terms) || []).forEach(r => { if (has(r.position)) prevPos[r.keyword] = r.position; });
  const rowHTML = r => {
    const was = prevPos[r.keyword];
    const mvN = (has(r.position) && has(was)) ? Math.round(was - r.position) : null;
    const mv  = !has(mvN) || mvN === 0 ? '<span class="mv-flat">—</span>'
              : mvN > 0 ? `<span class="mv-up">↑ ${mvN}</span>`
                        : `<span class="mv-down">↓ ${Math.abs(mvN)}</span>`;
    return `<tr><td class="kw">${r.keyword}${r.clinic ? ` <span class="tag tag-loc">${r.clinic}</span>` : ''}</td>
      <td class="r">${num(r.clicks)}</td>
      <td class="r pos">${has(r.position) ? '#' + r.position.toFixed(1) : '—'}</td>
      <td class="r">${mv}</td></tr>`;
  };
  el.innerHTML = '<table class="tbl"><thead><tr><th>Search</th><th class="r">Clicks</th>' +
    '<th class="r">Avg position</th><th class="r">Movement</th></tr></thead><tbody>' +
    rows.slice().sort((a, b) => b.clicks - a.clicks).map(rowHTML).join('') + '</tbody></table>' +
    '<div class="table-note">Searches for your services (not your clinic name) that brought ' +
    'the most clicks from Google this month. Position is Google&rsquo;s average across everyone ' +
    'who searched, from Search Console.</div>';
}

/* ─── SOCIAL — optional (m.social). Platform figures come from Meta Business Suite
   screenshots/exports, which only show rounded values ("510.1K"), so `value` is stored
   as the exact string Meta displays and `change` is Meta's own % vs the previous 30 days.
   Never rebuild a precise number from a rounded one. The website row is GA4 Organic
   Social and compares against last month's social.website like every other block. ─── */
/* Optional one-off "spotlight" panel, e.g. a TV campaign's effect on traffic.
   m.spotlight = {title, intro, columns:[...], rows:[[label, v1, v2...]], note}.
   Only renders when the month carries it AND the client's shell has #spotlight-section,
   so every other client is untouched. Values are printed as given (pre-formatted). */
function renderSpotlight(m) {
  const wrap = document.getElementById('spotlight-section');
  const el   = document.getElementById('spotlight');
  if (!wrap || !el) return;
  const s = m.spotlight;
  if (!s) { wrap.style.display = 'none'; el.innerHTML = ''; return; }
  wrap.style.display = '';
  const lbl = wrap.querySelector('.section-label');
  if (lbl && s.title) lbl.textContent = s.title;
  const cols = s.columns || [];
  el.innerHTML = (s.intro ? `<div class="table-note" style="margin-top:0">${s.intro}</div>` : '') +
    (s.rows && s.rows.length ?
      '<table class="tbl"><thead><tr>' + cols.map((c, i) => `<th${i ? ' class="r"' : ''}>${c}</th>`).join('') +
      '</tr></thead><tbody>' + s.rows.map(r => '<tr>' +
        r.map((v, i) => `<td${i ? ' class="r"' : ''}>${typeof v === 'number' ? num(v) : v}</td>`).join('') +
      '</tr>').join('') + '</tbody></table>' : '') +
    (s.note ? `<div class="table-note">${s.note}</div>` : '');
}

function renderSocial(m, prev) {
  const wrap = document.getElementById('social-section');
  const el   = document.getElementById('social');
  if (!wrap || !el) return;
  const s = m.social;
  if (!s || (!(s.platforms || []).length && !s.website)) { wrap.style.display = 'none'; el.innerHTML = ''; return; }
  wrap.style.display = '';
  /* s.neutral_changes: show Meta's arrows in grey, for a month compared against a
     spike where a context note carries the story (Gunnebah Nov 26). Opt-in per month. */
  const up = s.neutral_changes ? 'delta-flat' : 'delta-up';
  const dn = s.neutral_changes ? 'delta-flat' : 'delta-down';
  const chg = c => !has(c) ? { cls:'delta-flat', str:'' }
    : c > 0 ? { cls:up, str:'↑ +' + c + '%' }
    : c < 0 ? { cls:dn, str:'↓ ' + Math.abs(c) + '%' }
            : { cls:'delta-flat', str:'—' };
  let out = '';
  (s.platforms || []).forEach(pl => {
    const fol = has(pl.followers) ? ` · ${num(pl.followers)} followers` : '';
    out += `<div class="table-note"><strong>${pl.name}</strong>${fol}</div>` +
      '<div class="kpi-row strip">' +
      (pl.metrics || []).map(x => kpiHTML(x.label, x.value, chg(x.change))).join('') + '</div>';
  });
  const w = s.website, pw = prev && prev.social && prev.social.website;
  const hib = s.neutral_changes ? null : true;
  if (w) {
    out += '<div class="table-note"><strong>Website visits from social</strong></div>' +
      '<div class="kpi-row strip">' +
      kpiHTML('Visits', has(w.sessions) ? num(w.sessions) : '—', delta(w.sessions, pw && pw.sessions, hib)) +
      kpiHTML('From Facebook', has(w.facebook) ? num(w.facebook) : '—', delta(w.facebook, pw && pw.facebook, hib)) +
      kpiHTML('From Instagram', has(w.instagram) ? num(w.instagram) : '—', delta(w.instagram, pw && pw.instagram, hib)) +
      kpiHTML('Enquiries', has(w.conversions) ? num(w.conversions) : '—', delta(w.conversions, pw && pw.conversions, hib)) +
      '</div>';
  }
  if (s.note) out += `<div class="table-note">${s.note}</div>`;
  el.innerHTML = out;
}

/* ─── comment lists — items are strings, or {text, url} for links ─── */
/* variant 'done' swaps the gold star for a gold tick — completed work is
   shipped work, not a win, and marking it with a star oversells it. */
/* ─── booking funnel ─── */
/* Four places, three actions. Optional: a client with no `funnel` key never sees it.
   The channel choice is card-local state so switching month keeps the same channel. */
var FN_CHANNEL = 'all';

function renderFunnel(m) {
  const wrap = document.getElementById('funnel-section');
  const el   = document.getElementById('funnel');
  const f    = m.funnel;

  const note = document.getElementById('funnel-note');
  if (!f || !f.channels || !f.channels.length) {
    if (wrap) wrap.style.display = 'none';
    if (note) note.textContent = '';
    if (el) el.innerHTML = '';
    return;
  }
  if (wrap) wrap.style.display = '';

  const chans = f.channels;
  const byKey = k => chans.find(c => c.key === k);
  if (!byKey(FN_CHANNEL)) FN_CHANNEL = chans[0].key;

  const steps = c => [c.impressions, c.visits, c.booking_page, c.bookings];
  const system = f.booking_system || 'the booking system';

  const NAMES = ['Impressions', 'Website visits', system + ' booking page', 'Bookings'];
  const TIPS  = ['Times an ad or listing was shown',
                 'Sessions recorded in Google Analytics',
                 'Sessions that reached the ' + system + ' booking page',
                 'Confirmed ' + system + ' appointments, not enquiries or button clicks'];
  const BARS  = ['#B7AC97', '#17140E', '#8A6F3E', '#C29A50'];
  const ACTS  = ['clicked through to the website', 'opened the booking page', 'finished booking'];

  /* This funnel is the ONLINE booking path only. People who ring or fill in the contact
     form leave it at Website visits and never come back, so without this line the drop
     to the booking page reads as pure loss. */
  if (note) note.textContent = 'The online booking path only. Phone calls and contact form '
    + 'enquiries leave this funnel at Website visits. Both are counted in the Website section.';

  /* Bars use a log scale. 47,861 impressions and 9 bookings can't share a linear one —
     every step below the first renders as an invisible sliver. The log gives the taper;
     the percentage and the count beside it give the real size. */
  const width = (v, top) => (Math.log10(Math.max(v, 1)) / Math.log10(top)) * 100;
  const pctOf = (a, b) => (a / b) * 100;
  const pctTxt = n => n.toFixed(n < 10 ? 1 : 0) + '%';
  /* A channel with a zero or missing step can't carry a rate — bail rather than print NaN. */
  const usable = c => steps(c).every(v => has(v) && v > 0);

  const c = byKey(FN_CHANNEL);
  const v = steps(c);
  const top = v[0];

  let body = '';
  v.forEach((value, i) => {
    if (i > 0) {
      body += '<div class="fn-gap"><span class="fn-rule"></span>'
            + '<span class="fn-pct">' + (has(value) && v[i-1] ? pctTxt(pctOf(value, v[i-1])) : '—')
            + '<span>' + ACTS[i-1] + '</span></span></div>';
    }
    body += '<div class="fn-step">'
          + '<span class="fn-label" title="' + TIPS[i] + '">' + NAMES[i] + '</span>'
          + '<span class="fn-value">' + (has(value) ? num(value) : '—') + '</span>'
          + '<span class="fn-track"><span class="fn-fill" style="width:'
          + (has(value) ? width(value, top) : 0) + '%;background:' + BARS[i] + '"></span></span>'
          + '</div>';
  });

  /* Both lines below are computed from the numbers on the card, so neither can go
     stale and nobody has to hand-write a note each month. */
  let insight = '';
  if (usable(c)) {
    const early = pctOf(v[2], v[1]) <= pctOf(v[3], v[2]);
    insight = early
      ? '<b>The biggest drop is before they reach the booking page.</b> '
        + num(v[1] - v[2]) + ' of ' + num(v[1]) + ' visited the website and never opened ' + system + '.'
      : '<b>The biggest drop is inside the booking page.</b> '
        + num(v[2] - v[3]) + ' of ' + num(v[2]) + ' opened ' + system + " and didn't finish booking.";
  }

  /* A rate means nothing on its own, so the second line is always a comparison. */
  const endRate = x => (x.bookings / x.visits) * 100;
  const all = byKey('all');
  let compare = '';
  if (all && usable(all)) {
    const overall = endRate(all);
    if (FN_CHANNEL === 'all') {
      const others = chans.filter(x => x.key !== 'all' && usable(x))
                          .sort((a, b) => endRate(b) - endRate(a));
      if (others.length >= 2) {
        const best = others[0], worst = others[others.length - 1];
        compare = '<b>' + best.label + '</b> converts best: ' + endRate(best).toFixed(1)
                + '% of its visitors book. <b>' + worst.label + '</b> is lowest at '
                + endRate(worst).toFixed(1) + '%.';
      }
    } else if (usable(c)) {
      const r = endRate(c);
      const stance = r > overall * 1.15 ? 'ahead of'
                   : (r < overall * 0.85 ? 'behind' : 'in line with');
      compare = '<b>' + r.toFixed(1) + '%</b> of ' + c.label + ' visitors end up booking, '
              + stance + ' the <b>' + overall.toFixed(1) + '%</b> across all channels.';
    }
  }

  el.innerHTML =
      '<div class="fn-head"><span class="fn-ctx">' + c.label + '</span>'
    + '<div class="fn-toggle" role="group" aria-label="Channel">'
    + chans.map(x => '<button type="button" data-fn="' + x.key + '" aria-pressed="'
        + (x.key === FN_CHANNEL) + '">' + x.label + '</button>').join('')
    + '</div></div>'
    + '<div class="fn-steps">' + body + '</div>'
    + ((insight || compare)
        ? '<div class="fn-foot"><div class="fn-insight">' + insight + '</div>'
          + '<div class="fn-compare">' + compare + '</div></div>'
        : '');

  el.querySelectorAll('.fn-toggle button').forEach(b => {
    b.addEventListener('click', () => { FN_CHANNEL = b.dataset.fn; renderFunnel(m); });
  });
}

function renderList(elId, items, emptyMsg, variant) {
  const el = document.getElementById(elId);
  if (!items || !items.length) { el.innerHTML = emptyPanel(emptyMsg); return; }
  const li = i => {
    if (typeof i === 'string') return `<li>${i}</li>`;
    if (i.url) return `<li><a href="${i.url}" target="_blank" rel="noopener">${i.text}</a></li>`;
    return `<li>${i.text}${i.note ? ` <span class="na">(${i.note})</span>` : ''}</li>`;
  };
  el.innerHTML = `<div class="notes${variant === 'done' ? ' done' : ''}"><ul>`
               + items.map(li).join('') + '</ul></div>';
}

/* Optional "What's Next" list. The section is built on the fly, so only a month that
   carries a `plan` shows it and no page shell has to change. */
function renderPlan(m) {
  let wrap = document.getElementById('plan-section');
  if (!m.plan || !m.plan.length) { if (wrap) wrap.style.display = 'none'; return; }
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'plan-section';
    wrap.innerHTML = '<div class="section-label">What\'s Next</div>'
                   + '<div class="panel"><div id="plan"></div></div>';
    document.getElementById('completed').closest('.panel').after(wrap);
  }
  wrap.style.display = '';
  renderList('plan', m.plan);
}

/* ─── month switch ─── */
function setMonth(key) {
  const idx  = DATA.months.findIndex(m => m.key === key);
  const m    = DATA.months[idx];
  const stored = idx > 0 ? DATA.months[idx - 1] : null;
  /* compare_baseline: when the stored prior month used a different date window,
     a month can carry the prior month's figures on a matching window. Only the
     blocks/fields it gives are swapped in; the prior month itself is untouched. */
  let prev = stored;
  if (stored && m.compare_baseline) {
    prev = Object.assign({}, stored);
    Object.keys(m.compare_baseline).forEach(function (b) {
      prev[b] = Object.assign({}, stored[b] || {}, m.compare_baseline[b]);
    });
  }

  document.querySelectorAll('.toggle button').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('btn-' + key);
  if (btn) btn.classList.add('active');

  renderSummary(m);
  renderBusiness(m, prev);
  renderPaid(m, prev);
  renderSpendBreakdown(m);
  renderEnquiryLog(m);
  renderServices(m, prev);
  renderSite(m, prev);
  renderSeo(m, prev);
  renderMaps(m, prev);
  renderSearchTerms(m, prev);
  renderSocial(m, prev);
  renderSpotlight(m);
  renderFunnel(m);
  const hlWrap = document.getElementById('highlights-section');
  if (hlWrap) hlWrap.style.display = (m.highlights && m.highlights.length) ? '' : 'none';
  renderList('highlights', m.highlights, 'No highlights logged for this month.');
  renderList('completed',  m.completed,  'No completed work logged for this month.', 'done');
  renderPlan(m);
}

/* ─── bootstrap ─── */
async function init() {
  try {
    /* Published pages have the data inlined by scripts/build.py before encryption —
       fetching a separate data.json would leave the numbers readable next to an
       encrypted page. Falls back to fetch() for local preview of an unbuilt client. */
    if (window.__DASH_DATA__) {
      DATA = window.__DASH_DATA__;
    } else {
      const resp = await fetch('data.json');
      DATA = await resp.json();
    }

    document.getElementById('client-name').textContent = DATA.client;
    document.title = DATA.client + ' — Performance Dashboard';

    /* Scaffolded but not yet reported on. Show an honest holding state — an empty
       shell of zeroed panels would claim a month of nothing happened. */
    if (!DATA.months || !DATA.months.length) {
      document.getElementById('dash-body').style.display = 'none';
      const aw = document.getElementById('awaiting');
      aw.style.display = '';
      aw.innerHTML = '<div class="panel"><div class="empty">'
        + 'Your dashboard is set up and ready. Your figures appear here after your '
        + 'first monthly report.</div></div>';
      document.getElementById('foot').textContent = '';
      return;
    }

    /* SEO isn't on every client's plan. Hide the sections outright rather than
       leave empty panels that read as a gap in the work. */
    if (DATA.seo === false) {
      ['seo-section', 'rankings-section'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
    }

    /* `website: false` (no GA4 access for this client): hide the whole Website
       section instead of showing an empty "no analytics" panel every month. */
    if (DATA.website === false) {
      const tp = document.getElementById('site-traffic');
      const panel = tp && tp.closest('.panel');
      if (panel) {
        const sub = panel.previousElementSibling;
        const lbl = sub && sub.previousElementSibling;
        [panel, sub, lbl].forEach(el => {
          if (el && (el === panel || el.classList.contains('sub-label') || el.classList.contains('section-label')))
            el.style.display = 'none';
        });
      }
      ['site-conv-block', 'site-pages-block'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
    }

    /* newest month first (far left) — months[] stays chronological so deltas
       keep comparing against the preceding month */
    document.getElementById('month-toggle').innerHTML =
      DATA.months.slice().reverse()
        .map(m => `<button id="btn-${m.key}" onclick="setMonth('${m.key}')">${m.label}</button>`).join('');

    /* A missing updated_at made new Date(null) fall back to the epoch and the footer
       read "Updated 1 Jan 1970" on every client that never had one set. Drop the clause
       rather than print a date we don't have. */
    const d = DATA.updated_at ? new Date(DATA.updated_at) : null;
    /* Only name Business Profile as a source when a month actually carries Maps data,
       so a client without a tracked profile isn't told we used a source we didn't. */
    const hasMaps = DATA.months.some(m => m.maps);
    const sources = (DATA.seo === false
      ? (DATA.website === false ? 'Google Ads & Meta Ads' : 'Google Ads, Meta Ads & GA4')
      : 'Google Ads, Meta Ads, GA4, Search Console & SE Ranking')
      + (hasMaps ? ' & Google Business Profile' : '');
    const stamp = (d && !isNaN(d)) ? ' · Updated ' +
      d.toLocaleDateString('en-AU', { day:'numeric', month:'short', year:'numeric' }) : '';
    document.getElementById('foot').textContent = sources + stamp;

    setMonth(DATA.months[DATA.months.length - 1].key);
  } catch (e) {
    document.getElementById('foot').textContent =
      'Could not load data.json. To preview locally: python3 -m http.server 8765';
    console.error(e);
  }
}
init();
