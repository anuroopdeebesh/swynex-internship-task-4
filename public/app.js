'use strict';

const state = {
  token: null,
  session: null,
};

const PRESETS = {
  valid: {
    listing_id: 'LISTING-0025',
    provider: 'Provider A',
    category: 'Office',
    price: '199',
    status: 'open',
    extra: false,
  },
  empty: {
    listing_id: '',
    provider: '',
    category: '   ',
    price: '',
    status: '',
    extra: false,
  },
  negative: {
    listing_id: 'LISTING-0026',
    provider: 'Provider A',
    category: 'Home',
    price: '-50',
    status: 'open',
    extra: false,
  },
  badStatus: {
    listing_id: 'LISTING-0027',
    provider: 'Provider A',
    category: 'Electronics',
    price: '120',
    status: 'archived_unknown',
    extra: false,
  },
  duplicate: {
    listing_id: 'LISTING-0001',
    provider: 'Provider A',
    category: 'Electronics',
    price: '352',
    status: 'open',
    extra: false,
  },
  crossProvider: {
    listing_id: 'LISTING-0030',
    provider: 'Provider C',
    category: 'Home',
    price: '210',
    status: 'open',
    extra: false,
  },
  massAssign: {
    listing_id: 'LISTING-0029',
    provider: 'Provider A',
    category: 'Office',
    price: '80',
    status: 'open',
    extra: true,
  },
};

function el(id) {
  return document.getElementById(id);
}

function showResponse(method, path, status, payload) {
  const badge = el('last-status');
  badge.textContent = `HTTP ${status}`;
  badge.className = 'http-badge ' + (status >= 200 && status < 300 ? 'ok' : status >= 500 ? 'err' : 'warn');
  const actor = state.session
    ? `${state.session.role}${state.session.providerScope ? ` (${state.session.providerScope})` : ''}`
    : 'unauthenticated';
  el('last-request').textContent = `${method} ${path}  ·  actor: ${actor}`;
  el('response-console').textContent = JSON.stringify(payload, null, 2);
}

async function apiFetch(method, path, body = undefined) {
  const headers = {};
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  const options = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({ ok: false, error: { message: 'Non-JSON response' } }));
  return { status: response.status, data };
}

function updateSessionUI() {
  const label = el('active-session-label');
  if (!state.session) {
    label.textContent = 'Active: Unauthenticated';
  } else if (state.session.role === 'provider') {
    label.textContent = `Active: provider (${state.session.providerScope})`;
  } else {
    label.textContent = `Active: ${state.session.role}`;
  }

  document.querySelectorAll('#session-buttons button').forEach((btn) => {
    const role = btn.dataset.role;
    const scope = btn.dataset.scope ?? null;
    const active =
      (!state.session && role === 'none') ||
      (state.session && state.session.role === role && (state.session.providerScope ?? null) === scope);
    btn.classList.toggle('is-active', active);
  });
}

async function checkHealth() {
  const pill = el('health-pill');
  try {
    const { status, data } = await apiFetch('GET', '/api/health');
    if (status === 200 && data.ok) {
      pill.textContent = `API Ready · ${data.currentCount}/${data.baselineCount} records`;
      pill.className = 'health-pill';
    } else {
      pill.textContent = 'API Unhealthy';
      pill.className = 'health-pill offline';
    }
  } catch {
    pill.textContent = 'API Offline';
    pill.className = 'health-pill offline';
  }
}

async function loadSummary() {
  const { status, data } = await apiFetch('GET', '/api/summary');
  if (status !== 200 || !data.ok) return;
  el('stat-total').textContent = String(data.totalListings);
  el('stat-open').textContent = String(data.byStatus.open ?? 0);
  el('stat-pending').textContent = String(data.byStatus.pending ?? 0);
  el('stat-closed').textContent = String(data.byStatus.closed ?? 0);
  el('stat-avg').textContent = data.priceStats.average !== null ? String(data.priceStats.average) : '—';
}

function renderListings(items, total) {
  const tbody = el('listings-tbody');
  el('table-count').textContent = `Showing ${items.length} of ${total} records`;
  tbody.innerHTML = '';

  if (items.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'empty-row';
    td.textContent = 'No listings match the current filters.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const item of items) {
    const tr = document.createElement('tr');

    const tdId = document.createElement('td');
    const code = document.createElement('code');
    code.textContent = item.listing_id;
    tdId.appendChild(code);

    const tdProvider = document.createElement('td');
    tdProvider.textContent = item.provider;

    const tdCategory = document.createElement('td');
    tdCategory.textContent = item.category;

    const tdPrice = document.createElement('td');
    tdPrice.className = 'num';
    tdPrice.textContent = String(item.price);

    const tdStatus = document.createElement('td');
    const pill = document.createElement('span');
    pill.className = `status-pill status-${item.status}`;
    pill.textContent = item.status;
    tdStatus.appendChild(pill);

    const tdActions = document.createElement('td');
    tdActions.className = 'actions-col';

    const cycleBtn = document.createElement('button');
    cycleBtn.type = 'button';
    cycleBtn.className = 'btn-sm';
    cycleBtn.textContent = '+10 Price';
    cycleBtn.addEventListener('click', async () => {
      const path = `/api/listings/${encodeURIComponent(item.listing_id)}`;
      const { status, data } = await apiFetch('PATCH', path, { price: item.price + 10 });
      showResponse('PATCH', path, status, data);
      if (status === 200) {
        await refreshAll();
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-danger-sm';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      const path = `/api/listings/${encodeURIComponent(item.listing_id)}`;
      const { status, data } = await apiFetch('DELETE', path);
      showResponse('DELETE', path, status, data);
      if (status === 200) {
        await refreshAll();
      }
    });

    tdActions.appendChild(cycleBtn);
    tdActions.appendChild(delBtn);

    tr.append(tdId, tdProvider, tdCategory, tdPrice, tdStatus, tdActions);
    tbody.appendChild(tr);
  }
}

async function loadListings() {
  const params = new URLSearchParams();
  const provider = el('filter-provider').value;
  const category = el('filter-category').value;
  const status = el('filter-status').value;
  const search = el('filter-search').value.trim();

  if (provider) params.set('provider', provider);
  if (category) params.set('category', category);
  if (status) params.set('status', status);
  if (search) params.set('search', search);

  const query = params.toString();
  const path = query ? `/api/listings?${query}` : '/api/listings';
  const res = await apiFetch('GET', path);
  if (res.status === 200 && res.data.ok) {
    renderListings(res.data.items, res.data.total);
  } else {
    showResponse('GET', path, res.status, res.data);
  }
}

async function refreshAll() {
  await Promise.all([checkHealth(), loadSummary(), loadListings()]);
}

function bindEvents() {
  document.querySelectorAll('#session-buttons button').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const role = btn.dataset.role;
      const scope = btn.dataset.scope;
      if (role === 'none') {
        state.token = null;
        state.session = null;
        updateSessionUI();
        showResponse('LOCAL', 'session.clear()', 200, { ok: true, session: null });
        return;
      }
      const payload = scope ? { role, providerScope: scope } : { role };
      const { status, data } = await apiFetch('POST', '/api/auth/demo-session', payload);
      if (status === 200 && data.ok) {
        state.token = data.accessToken;
        state.session = data.session;
        updateSessionUI();
      }
      showResponse('POST', '/api/auth/demo-session', status, data);
    });
  });

  document.querySelectorAll('#preset-buttons button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = PRESETS[btn.dataset.preset];
      if (!preset) return;
      el('input-id').value = preset.listing_id;
      el('input-provider').value = preset.provider;
      el('input-category').value = preset.category;
      el('input-price').value = preset.price;
      el('input-status').value = preset.status;
      el('input-extra-field').checked = preset.extra;
    });
  });

  el('create-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const rawPrice = el('input-price').value;
    const priceValue =
      rawPrice.trim() === ''
        ? ''
        : Number.isFinite(Number(rawPrice))
          ? Number(rawPrice)
          : rawPrice;

    const payload = {
      listing_id: el('input-id').value,
      provider: el('input-provider').value,
      category: el('input-category').value,
      price: priceValue,
      status: el('input-status').value,
    };
    if (el('input-extra-field').checked) {
      payload.isAdmin = true;
    }

    const { status, data } = await apiFetch('POST', '/api/listings', payload);
    showResponse('POST', '/api/listings', status, data);
    if (status === 201) {
      await refreshAll();
    }
  });

  el('btn-diagnostics').addEventListener('click', async () => {
    const { status, data } = await apiFetch('GET', '/api/qa/diagnostics');
    showResponse('GET', '/api/qa/diagnostics', status, data);
  });

  el('btn-reset-store').addEventListener('click', async () => {
    const { status, data } = await apiFetch('POST', '/api/demo/reset');
    showResponse('POST', '/api/demo/reset', status, data);
    if (status === 200) {
      await refreshAll();
    }
  });

  el('filter-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await loadListings();
  });

  el('btn-clear-filters').addEventListener('click', async () => {
    el('filter-provider').value = '';
    el('filter-category').value = '';
    el('filter-status').value = '';
    el('filter-search').value = '';
    await loadListings();
  });
}

bindEvents();
updateSessionUI();
refreshAll();
