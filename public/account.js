// Profile and owner admin screens
const panel = $('#panel');
const send = (path, method = 'POST', body) => api(path, { method, body: body && JSON.stringify(body) });
const run = async (fn) => { try { await fn(); } catch (e) { alert(e.message); } };

function openPanel() { $('#app-view').classList.add('hidden'); panel.classList.remove('hidden'); window.scrollTo(0, 0); }
function closePanel(reload = true) {
  panel.classList.add('hidden'); panel.innerHTML = '';
  if (user) { showAuth(false); if (reload) loadFeed(true); }
}
function button(label, fn, parent) {
  const b = document.createElement('button');
  b.textContent = label; b.onclick = () => run(fn); parent.append(b);
  return b;
}

function openProfile() {
  openPanel();
  panel.innerHTML = `
    <div class="card"><h3>My profile</h3>
      <div class="row">${avatarHtml(user)}<input type="file" id="pf-file" accept="image/*"></div>
      <label>Real name<input id="pf-real" maxlength="60" value="${escape(user.realName)}"></label>
      <label>Nickname<input id="pf-nick" maxlength="30" value="${escape(user.nickname)}"></label>
      <label>Post under<select id="pf-as">
        <option value="username">Username (${escape(user.username)})</option>
        <option value="nickname">Nickname</option><option value="realName">Real name</option></select></label>
      <div class="row" id="pf-actions"></div></div>
    <div class="card"><h3>Change password</h3>
      <input type="password" id="pw-old" placeholder="Current password">
      <input type="password" id="pw-new" placeholder="New password (8+ characters)">
      <div class="row" id="pw-actions"></div></div>`;
  $('#pf-as').value = user.postAs || 'username';
  const done = (data) => { user = data.user; openProfile(); };
  button('Save profile', async () => {
    done(await send('/api/account/profile', 'PUT', { realName: $('#pf-real').value, nickname: $('#pf-nick').value, postAs: $('#pf-as').value }));
    alert('Saved');
  }, $('#pf-actions'));
  if (user.avatar) button('Remove picture', async () => done(await send('/api/account/avatar', 'DELETE')), $('#pf-actions'));
  button('Back to feed', () => closePanel(), $('#pf-actions'));
  $('#pf-file').onchange = (e) => run(async () => {
    if (!e.target.files[0]) return;
    const fd = new FormData();
    fd.append('avatar', await compressImage(e.target.files[0], 400));
    const data = await api('/api/account/avatar', { method: 'POST', body: fd });
    user.avatar = data.user.avatar; // keep any unsaved name edits on screen
    $('#panel .avatar').outerHTML = avatarHtml(user);
  });
  button('Update password', async () => {
    const data = await send('/api/account/password', 'PUT', { current: $('#pw-old').value, password: $('#pw-new').value });
    token = data.token; localStorage.setItem('token', token);
    $('#pw-old').value = $('#pw-new').value = '';
    alert('Password changed. Other devices are signed out.');
  }, $('#pw-actions'));
  if (user.isOwner) return;
  panel.insertAdjacentHTML('beforeend', `<div class="card"><h3>Delete account</h3>
    <p>Permanently removes your account, posts and comments.</p>
    <input type="password" id="del-pw" placeholder="Your password"><div class="row" id="del-actions"></div></div>`);
  button('Delete my account', async () => {
    if (!confirm('Delete your account for good?')) return;
    await send('/api/account', 'DELETE', { password: $('#del-pw').value });
    logout();
  }, $('#del-actions'));
}

function openAdmin(tab = 'stats', q = '') {
  openPanel();
  panel.innerHTML = '<div class="row" id="tabs"></div><div id="body">Loading…</div>';
  for (const [id, label] of [['stats', 'Overview'], ['reported', 'Reports'], ['users', 'Users'], ['active', 'Live posts'], ['archived', 'Archive'], ['comments', 'Comments'], ['push', 'Broadcast']]) {
    button(label, () => openAdmin(id), $('#tabs')).classList.toggle('on', id === tab);
  }
  button('Back to feed', () => closePanel(), $('#tabs'));
  const body = $('#body');
  const item = (html, actions) => {
    const d = document.createElement('div');
    d.className = 'card';
    d.innerHTML = `${html}<div class="row"></div>`;
    for (const [label, path, ask, method] of actions) {
      button(label, async () => {
        let data;
        if (label === 'Reset password') {
          const password = prompt('Temporary password (8+ characters)');
          if (!password) return;
          data = { password };
        } else if (ask && !confirm(`${label}?`)) return;
        await send(path, method, data);
        if (data) alert('Password reset');
        openAdmin(tab, q);
      }, d.lastChild);
    }
    body.append(d);
  };
  run(async () => {
    if (tab === 'push') {
      body.innerHTML = '<div class="card"><input id="bc-title" maxlength="80" placeholder="Title"><input id="bc-body" maxlength="200" placeholder="Message"><div class="row" id="bc"></div></div>';
      button('Send to all devices', async () => {
        if (!confirm('Send this notification to everyone?')) return;
        await send('/api/admin/broadcast', 'POST', { title: $('#bc-title').value, body: $('#bc-body').value });
        alert('Sent');
      }, $('#bc'));
      return;
    }
    if (tab === 'stats') {
      const stats = await api('/api/admin/stats');
      body.innerHTML = Object.entries(stats).map(([k, v]) => `<div class="card"><b>${v}</b> ${k}</div>`).join('');
      return;
    }
    const kind = tab === 'users' || tab === 'comments' ? tab : 'posts';
    const data = await api(`/api/admin/${kind}?q=${encodeURIComponent(q)}${kind === 'posts' ? `&filter=${tab}` : ''}`);
    body.innerHTML = `<input id="search" placeholder="Search, then press Enter" value="${escape(q)}">`;
    $('#search').onkeydown = (e) => { if (e.key === 'Enter') openAdmin(tab, e.target.value); };
    if (!data[kind].length) body.insertAdjacentHTML('beforeend', '<p>Nothing here.</p>');
    for (const x of data[kind]) {
      const p = `/api/admin/${kind}/${x.id}/`;
      if (kind === 'users') {
        item(`<b>${escape(x.username)}</b> ${x.isOwner ? '(owner)' : x.role === 'admin' ? '(moderator)' : ''} ${x.banned ? '⛔ banned' : ''}<br>${escape(x.email)}<br>Real name: ${escape(x.realName || '—')} · Nickname: ${escape(x.nickname || '—')}`,
          x.isOwner ? [] : [[x.banned ? 'Unban' : 'Ban', p + 'ban', true], [x.role === 'admin' ? 'Remove moderator' : 'Make moderator', p + 'role', true],
            ['Reset password', p + 'reset'], ['Clear names and picture', p + 'clear', true], ['Delete user and content', p + 'delete', true]]);
      } else if (kind === 'comments') {
        item(`<b>${escape(x.author.username)}</b> · ${timeAgo(x.createdAt)}<br>${escape(x.content)}`, [['Delete', `/api/comments/${x.id}`, true, 'DELETE']]);
      } else {
        item(`<b>${escape(x.author.username)}</b> · ${x.category} · ${timeAgo(x.createdAt)}${x.reports ? ` · ${x.reports} report(s)` : ''}${x.hidden ? ' · hidden' : ''}<br>${escape(x.content || '(media only)')}${x.media.map((m) => `<br><a href="${absUrl(m.url)}" target="_blank" rel="noopener">View ${m.type}</a>`).join('')}`,
          [[x.pinned ? 'Unpin' : 'Pin', p + 'pin'], x.hidden || x.reports ? ['Approve', p + 'restore'] : ['Hide', p + 'hide', true],
            x.archived ? ['Restore to feed', p + 'unarchive'] : ['Archive', p + 'archive', true], ['Delete', p + 'delete', true]]);
      }
    }
  });
}
