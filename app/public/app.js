const icons = { failurevault: '◉', cleanroom: '⌁', workflowwaste: '⌘', configgraph: '⌗', changeradar: '◎' };
async function getJSON(url) { const response = await fetch(url, { headers: { accept: 'application/json' } }); if (!response.ok) throw new Error('Request failed'); return response.json(); }
function renderTools(tools) {
  const grid = document.querySelector('#tool-grid');
  document.querySelector('#tool-count').textContent = `${tools.length} independent tools`;
  grid.replaceChildren(...tools.map((tool, index) => {
    const card = document.createElement('article'); card.className = 'tool-card';
    const top = document.createElement('div'); top.className = 'tool-top';
    const icon = document.createElement('span'); icon.className = 'tool-icon'; icon.textContent = icons[tool.id] || '◇';
    const number = document.createElement('span'); number.className = 'tool-number'; number.textContent = `0${index + 1}`;
    top.append(icon, number);
    const title = document.createElement('h3'); title.textContent = tool.name;
    const desc = document.createElement('p'); desc.textContent = tool.description;
    const state = document.createElement('span'); state.className = 'tool-state'; state.textContent = 'Available to engine';
    card.append(top, title, desc, state); return card;
  }));
}
function renderEvents(events) {
  const root = document.querySelector('#events');
  if (!events.length) { root.innerHTML = '<p class="muted">No supported GitHub events received yet. Install and configure the DevForge GitHub App to begin.</p>'; return; }
  root.replaceChildren(...events.slice().reverse().map(event => {
    const row = document.createElement('div'); row.className = 'event-row';
    const dot = document.createElement('span'); dot.className = 'event-dot';
    const details = document.createElement('div'); details.className = 'event-details';
    const name = document.createElement('b'); name.textContent = event.event + (event.action ? ` · ${event.action}` : '');
    const summary = document.createElement('small'); summary.textContent = event.summary || `Status: ${event.status}`;
    details.append(name, summary);
    const time = document.createElement('time'); time.textContent = new Date(event.completedAt || event.receivedAt).toLocaleTimeString();
    row.append(dot, details, time); return row;
  }));
}
async function refresh() {
  try {
    const [tools, health, activity] = await Promise.all([getJSON('/api/tools'), getJSON('/api/health'), getJSON('/api/events')]);
    renderTools(tools.tools); renderEvents(activity.events);
    const installLink = document.querySelector('#install-link');
    if (health.installUrl) { installLink.href = health.installUrl; installLink.hidden = false; }
    document.querySelector('#health-label').textContent = 'Online';
    document.querySelector('#backend-status').textContent = 'Online';
    document.querySelector('#github-status').textContent = health.githubAppConfigured ? 'Credentials detected' : 'Not configured';
    document.querySelector('#webhook-status').textContent = health.webhookConfigured ? 'Secret configured' : 'Not configured';
    document.querySelector('#engine-status').textContent = health.engineExecution === 'connected' ? 'Connected' : 'Not configured';
  } catch {
    document.querySelector('#health-label').textContent = 'Offline';
    document.querySelector('#backend-status').textContent = 'Unavailable';
    document.querySelector('#tool-grid').textContent = 'Could not connect to the DevForge backend.';
  }
}
refresh();
setInterval(() => { getJSON('/api/events').then(data => renderEvents(data.events)).catch(() => {}); }, 15000);
