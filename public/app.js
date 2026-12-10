const API = 'https://mcfeed.onrender.com';
let token = localStorage.getItem('token');
let user = null;
let socket = null;
let nextBefore = null;
let currentCategory = '';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// --- Auth ---
async function api(path, opts = {}) {
  const headers = { ...opts.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(API + path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showAuth(show) {
  $('#auth-view').classList.toggle('hidden', !show);
  $('#app-view').classList.toggle('hidden', show);
  if (!show && user) {
    $('#nav').innerHTML = `
      <span style="font-weight:600">${escape(user.username)}</span>
      <button id="logout">Log out</button>
    `;
    $('#user-avatar').textContent = user.username[0].toUpperCase();
    $('#logout')?.addEventListener('click', logout);
  } else {
    $('#nav').innerHTML = '';
  }
}

async function checkAuth() {
  if (!token) return showAuth(true);
  try {
    const data = await api('/api/auth/me');
    user = data.user;
    showAuth(false);
    connectSocket();
    await loadFeed(true);
    registerPush();
    if (pendingPostId) openPostFromNotification(pendingPostId);
  } catch {
    logout();
  }
}

function logout() {
  token = null;
  user = null;
  localStorage.removeItem('token');
  if (socket) socket.disconnect();
  showAuth(true);
}

$$('.tab').forEach(tab => tab.addEventListener('click', () => {
  $$('.tab').forEach(t => t.classList.remove('active'));
  tab.classList.add('active');
  const which = tab.dataset.tab;
  $('#login-form').classList.toggle('hidden', which !== 'login');
  $('#register-form').classList.toggle('hidden', which !== 'register');
  $('#auth-error').textContent = '';
}));

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: fd.get('identifier'), password: fd.get('password') })
    });
    token = data.token;
    user = data.user;
    localStorage.setItem('token', token);
    showAuth(false);
    connectSocket();
    loadFeed(true);
    registerPush();
  } catch (err) {
    $('#auth-error').textContent = err.message;
  }
});

$('#register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const data = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: fd.get('username'),
        email: fd.get('email'),
        password: fd.get('password')
      })
    });
    token = data.token;
    user = data.user;
    localStorage.setItem('token', token);
    showAuth(false);
    connectSocket();
    loadFeed(true);
    registerPush();
  } catch (err) {
    $('#auth-error').textContent = err.message;
  }
});

// --- Socket ---
function connectSocket() {
  const socketUrl = API || window.location.origin;
  socket = io(socketUrl, { auth: { token }, transports: ['websocket', 'polling'] });
  socket.on('connect', () => console.log('Socket connected to', socketUrl));
  socket.on('connect_error', (err) => console.error('Socket connect error', err.message));
  socket.on('post:new', (post) => {
    if (currentCategory && post.category !== currentCategory) return;
    if ($(`[data-post-id="${post.id}"]`)) return;
    if (window.scrollY > 200) {
      newPostCount++;
      showNewPostsPill();
    }
    $('#feed').prepend(renderPost(post));
  });
  socket.on('post:update', (post) => updatePost(post));
  socket.on('post:delete', ({ id }) => $(`[data-post-id="${id}"]`)?.remove());
  socket.on('post:reactions', ({ id, reactions }) => updateReactions(id, reactions));
  socket.on('comment:new', (payload) => {
    const { comment, commentCount } = payload;
    const postEl = $(`[data-post-id="${comment.post}"]`);
    if (!postEl) return;
    const toggle = postEl.querySelector('.comments-toggle');
    if (toggle) {
      toggle.dataset.count = commentCount;
      if (postEl.querySelector('.comments-section').classList.contains('hidden')) {
        toggle.innerHTML = `<i class="far fa-comment"></i> ${commentCount} comments`;
      }
    }
    const section = postEl.querySelector('.comments-section');
    if (section && !section.classList.contains('hidden')) {
      const sort = section.dataset.sort || 'newest';
      loadComments(comment.post, section, sort);
    }
  });
  socket.on('comment:update', () => refreshOpenComments());
  socket.on('comment:delete', (payload) => {
    const postEl = $(`[data-post-id="${payload.post}"]`);
    if (!postEl) return;
    const toggle = postEl.querySelector('.comments-toggle');
    if (toggle) {
      toggle.dataset.count = payload.commentCount;
      if (postEl.querySelector('.comments-section').classList.contains('hidden')) {
        toggle.innerHTML = `<i class="far fa-comment"></i> ${payload.commentCount} comments`;
      }
    }
    refreshOpenComments();
  });
  socket.on('comment:reactions', () => refreshOpenComments());
}

function refreshOpenComments() {
  $$('.comments-section:not(.hidden)').forEach(section => {
    const postId = section.closest('.post').dataset.postId;
    const sort = section.dataset.sort || 'newest';
    loadComments(postId, section, sort);
  });
}

// --- Feed ---
async function loadFeed(reset = false) {
  if (reset) {
    $('#feed').innerHTML = '';
    nextBefore = null;
  }
  const params = new URLSearchParams({ limit: 15 });
  if (nextBefore) params.set('before', nextBefore);
  if (currentCategory) params.set('category', currentCategory);
  try {
    const data = await api(`/api/posts?${params}`);
    data.posts.forEach(p => { if (!$(`[data-post-id="${p.id}"]`)) $('#feed').append(renderPost(p)); });
    nextBefore = data.next;
    $('#load-more').classList.toggle('hidden', !data.hasMore);
  } catch (err) {
    console.error(err);
  }
}

function canModify(authorId) {
  return user && (user.id === authorId || user.role === 'admin');
}

const absUrl = (u) => (u && u.startsWith('/') ? API + u : u);

function renderPost(p) {
  const div = document.createElement('article');
  div.className = 'post card';
  div.dataset.postId = p.id;
  div.dataset.category = p.category;
  div.dataset.myStillThere = p.myStillThere ? '1' : '0';
  div.dataset.myCleared = p.myCleared ? '1' : '0';
  const mediaHtml = (p.media || []).map(m =>
    m.type === 'image'
      ? `<img src="${absUrl(m.url)}" alt="" class="clickable-img" data-full="${absUrl(m.url)}">`
      : `<video src="${absUrl(m.url)}" controls playsinline></video>`
  ).join('');
  const reactions = p.reactions || { counts: {}, total: 0, mine: null };
  const reactionBtns = ['like','love','haha','wow','sad','angry'].map(t =>
    `<span data-type="${t}" class="${reactions.mine === t ? 'mine' : ''}">${emoji(t)} ${reactions.counts[t] || 0}</span>`
  ).join('');
  const deleteBtn = canModify(p.author.id) ? `<button class="delete-post icon-btn" title="Delete"><i class="fas fa-trash"></i></button>` : '';
  const editBtn = canModify(p.author.id) ? `<button class="edit-post icon-btn" title="Edit"><i class="fas fa-pen"></i></button>` : '';
  const pinBtn = user && user.role === 'admin' ? `<button class="pin-post icon-btn" title="${p.pinned ? 'Unpin' : 'Pin'}"><i class="fas fa-thumbtack"></i></button>` : '';
  const mapsLink = p.location ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.location + ', Milledgeville, GA')}" target="_blank" rel="noopener" class="maps-link">🗺️ Maps</a>` : '';
  const confirmed = p.confirmedAt ? `<span class="confirmed">confirmed ${timeAgo(p.confirmedAt)}</span>` : '';
  const alertActions = ['roadblock','traffic','accident','hazard'].includes(p.category) && !p.cleared
    ? `<button class="confirm-btn${p.myStillThere ? ' voted' : ''}"${p.myStillThere ? ' disabled' : ''}>${p.myStillThere ? '✓ ' : ''}Still there? (${p.stillThereCount || 0}/8)</button><button class="clear-btn${p.myCleared ? ' voted' : ''}"${p.myCleared ? ' disabled' : ''}>${p.myCleared ? '✓ ' : ''}Cleared (${p.clearedCount || 0}/8)</button>` : '';
  div.innerHTML = `
    <div class="post-menu">${editBtn}${deleteBtn}${pinBtn}</div>
    <div class="post-header">
      <div class="post-author-info">
        <div class="avatar">${(p.author.username || '?')[0].toUpperCase()}</div>
        <div>
          <div class="post-author">${escape(p.author.username)} ${p.author.role === 'admin' ? '<span style="color:var(--accent);font-size:0.8rem">✓</span>' : ''} ${p.pinned ? '📌' : ''}</div>
          <div class="post-meta">
            <span class="category-badge ${p.category}">${p.category}</span>
            ${p.location ? `<span>📍 ${escape(p.location)}</span>` : ''}
            <span>${timeAgo(p.createdAt)}</span>
            ${p.edited ? '<span>edited</span>' : ''}
            ${confirmed}
          </div>
        </div>
      </div>
    </div>
    <div class="post-content">${escape(p.content)}</div>
    ${mediaHtml ? `<div class="media">${mediaHtml}</div>` : ''}
    <div class="post-actions">
      <div class="reactions">${reactionBtns}</div>
      <div class="comments-toggle" data-count="${p.commentCount || 0}">
        <i class="far fa-comment"></i> ${p.commentCount || 0} comments
      </div>
    </div>
    <div class="alert-actions">${alertActions} ${mapsLink} <button class="share-btn">Share</button> <button class="report-btn">Report</button></div>
    <div class="comments-section hidden"></div>
  `;
  div.querySelectorAll('.reactions span').forEach(s => s.addEventListener('click', () => react(p.id, s.dataset.type)));
  div.querySelector('.comments-toggle').addEventListener('click', () => toggleComments(div, p.id));
  div.querySelector('.delete-post')?.addEventListener('click', () => deletePost(p.id));
  div.querySelector('.edit-post')?.addEventListener('click', () => editPost(div, p));
  div.querySelector('.pin-post')?.addEventListener('click', () => pinPost(p.id));
  div.querySelector('.confirm-btn')?.addEventListener('click', () => confirmPost(p.id));
  div.querySelector('.clear-btn')?.addEventListener('click', () => clearPost(p.id));
  div.querySelector('.report-btn')?.addEventListener('click', () => reportPost(p.id));
  div.querySelector('.share-btn')?.addEventListener('click', () => sharePost(p));
  div.querySelectorAll('.clickable-img').forEach(img => {
    img.addEventListener('click', () => openLightbox(img.dataset.full));
  });
  return div;
}

function emoji(t) {
  return { like:'👍', love:'❤️', haha:'😂', wow:'😮', sad:'😢', angry:'😡' }[t] || '👍';
}

function updatePost(p) {
  const el = $(`[data-post-id="${p.id}"]`);
  if (!el) return;
  // Socket broadcasts carry no per-user flags; keep this user's own vote state
  if (p.myStillThere === undefined) p.myStillThere = el.dataset.myStillThere === '1';
  if (p.myCleared === undefined) p.myCleared = el.dataset.myCleared === '1';
  el.replaceWith(renderPost(p));
}

function updateReactions(id, reactions) {
  const el = $(`[data-post-id="${id}"] .reactions`);
  if (!el) return;
  el.querySelectorAll('span').forEach(s => {
    const t = s.dataset.type;
    s.innerHTML = `${emoji(t)} ${reactions.counts[t] || 0}`;
    s.classList.toggle('mine', reactions.mine === t);
  });
}

async function react(id, type) {
  try {
    await api(`/api/posts/${id}/react`, { method: 'POST', body: JSON.stringify({ type }) });
  } catch (err) { console.error(err); }
}

async function deletePost(id) {
  if (!confirm('Delete this post? This cannot be undone.')) return;
  try {
    await api(`/api/posts/${id}`, { method: 'DELETE' });
    $(`[data-post-id="${id}"]`)?.remove();
  } catch (err) {
    alert(err.message);
  }
}

async function editPost(div, p) {
  const contentEl = div.querySelector('.post-content');
  const current = p.content || '';
  const input = document.createElement('textarea');
  input.value = current;
  input.className = 'edit-input';
  contentEl.replaceWith(input);
  const save = document.createElement('button');
  save.textContent = 'Save';
  save.className = 'save-edit';
  input.after(save);
  save.onclick = async () => {
    try {
      const data = await api(`/api/posts/${p.id}`, { method: 'PUT', body: JSON.stringify({ content: input.value }) });
      div.replaceWith(renderPost(data.post));
    } catch (err) { alert(err.message); }
  };
}

async function confirmPost(id) {
  try {
    const data = await api(`/api/posts/${id}/confirm`, { method: 'POST' });
    if (data.post) updatePost(data.post);
  } catch (err) { alert(err.message); }
}

async function clearPost(id) {
  if (!confirm('Mark this alert as cleared?')) return;
  try {
    const data = await api(`/api/posts/${id}/clear`, { method: 'POST' });
    if (data.cleared) $(`[data-post-id="${id}"]`)?.remove();
    else if (data.post) updatePost(data.post);
  } catch (err) { alert(err.message); }
}

async function reportPost(id) {
  if (!confirm('Report this post?')) return;
  try {
    const data = await api(`/api/posts/${id}/report`, { method: 'POST' });
    alert(data.hidden ? 'Post reported and hidden for review' : 'Report submitted');
    if (data.hidden) $(`[data-post-id="${id}"]`)?.remove();
  } catch (err) { alert(err.message); }
}

async function pinPost(id) {
  try {
    const data = await api(`/api/posts/${id}/pin`, { method: 'POST' });
    updatePost(data.post);
  } catch (err) { alert(err.message); }
}

async function sharePost(p) {
  const text = `${p.category.toUpperCase()}: ${(p.content || '').slice(0, 100)}`;
  const url = `${API}/?post=${p.id}`;
  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share) {
    try {
      await window.Capacitor.Plugins.Share.share({ title: 'MC Feed Alert', text, url, dialogTitle: 'Share alert' });
      return;
    } catch {}
  }
  if (navigator.share) {
    try { await navigator.share({ title: 'MC Feed Alert', text, url }); return; } catch {}
  }
  await navigator.clipboard.writeText(`${text}\n${url}`);
  alert('Link copied');
}

// New posts pill
let newPostCount = 0;
function showNewPostsPill() {
  let pill = document.getElementById('new-posts-pill');
  if (!pill) {
    pill = document.createElement('button');
    pill.id = 'new-posts-pill';
    pill.onclick = () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      pill.remove();
      newPostCount = 0;
    };
    document.body.appendChild(pill);
  }
  pill.textContent = `↑ ${newPostCount} new post${newPostCount > 1 ? 's' : ''}`;
  pill.style.display = 'block';
}

$$('.filter').forEach(f => f.addEventListener('click', () => {
  $$('.filter').forEach(x => x.classList.remove('active'));
  f.classList.add('active');
  currentCategory = f.dataset.cat;
  loadFeed(true);
}));

$('#load-more').addEventListener('click', () => loadFeed(false));

// --- Catch up after the app was backgrounded / open a post from a notification ---
let pendingPostId = null;

// Pull page 1 and add any posts the (suspended) socket missed, without resetting the feed.
async function syncNewPosts() {
  if (!token || !user) return;
  try {
    const params = new URLSearchParams({ limit: 15 });
    if (currentCategory) params.set('category', currentCategory);
    const data = await api(`/api/posts?${params}`);
    data.posts.filter(p => !$(`[data-post-id="${p.id}"]`)).reverse()
      .forEach(p => $('#feed').prepend(renderPost(p)));
  } catch (err) { console.error('syncNewPosts failed', err); }
}

function resumeApp() {
  if (!token || !user) return;
  if (socket && !socket.connected) socket.connect();
  syncNewPosts();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeApp(); });

async function openPostFromNotification(postId) {
  if (!postId) return;
  if (!token || !user) { pendingPostId = postId; return; }   // cold start: wait for login check
  pendingPostId = null;
  try {
    if (!$(`[data-post-id="${postId}"]`)) {
      const { post } = await api(`/api/posts/${postId}`);
      // A category filter could hide it, so go back to "All"
      if (currentCategory && post.category !== currentCategory) {
        currentCategory = '';
        $$('.filter').forEach(x => x.classList.toggle('active', x.dataset.cat === ''));
        await loadFeed(true);
      }
      if (!$(`[data-post-id="${post.id}"]`)) $('#feed').prepend(renderPost(post));
    }
  } catch (err) { console.error('openPostFromNotification failed', err); }
  highlightPost(postId);
}

// --- Composer ---
const mediaInput = $('#post-media');
const preview = $('#media-preview');
mediaInput.addEventListener('change', () => {
  preview.innerHTML = '';
  [...mediaInput.files].slice(0, 4).forEach(file => {
    const url = URL.createObjectURL(file);
    const el = file.type.startsWith('video') ? document.createElement('video') : document.createElement('img');
    el.src = url;
    if (el.tagName === 'VIDEO') el.controls = true;
    preview.append(el);
  });
});

$('#post-submit').addEventListener('click', async () => {
  const content = $('#post-content').value.trim();
  const category = $('#post-category').value;
  const location = $('#post-location').value.trim();
  const files = mediaInput.files;
  if (!content && !files.length) return alert('Add text or media');
  const fd = new FormData();
  fd.append('content', content);
  fd.append('category', category);
  if (location) fd.append('location', location);

  // Compress images before upload
  for (const f of [...files]) {
    if (f.type.startsWith('image/')) {
      const compressed = await compressImage(f);
      fd.append('media', compressed, compressed.name);
    } else {
      fd.append('media', f);
    }
  }

  try {
    await api('/api/posts', { method: 'POST', body: fd });
    $('#post-content').value = '';
    $('#post-location').value = '';
    mediaInput.value = '';
    preview.innerHTML = '';
  } catch (err) {
    alert(err.message);
  }
});

function compressImage(file, maxWidth = 1280, quality = 0.75) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      let { width, height } = img;
      if (width > maxWidth) {
        height = Math.round(height * (maxWidth / width));
        width = maxWidth;
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        const name = file.name.replace(/\.\w+$/, '.jpg');
        resolve(new File([blob], name, { type: 'image/jpeg' }));
      }, 'image/jpeg', quality);
    };
    img.onerror = () => resolve(file);
    img.src = url;
  });
}

// --- Comments ---
function toggleComments(postEl, postId) {
  const section = postEl.querySelector('.comments-section');
  const toggle = postEl.querySelector('.comments-toggle');
  if (section.classList.contains('hidden')) {
    section.classList.remove('hidden');
    loadComments(postId, section, 'newest');
    toggle.innerHTML = `<i class="fas fa-chevron-up"></i> Hide comments`;
  } else {
    section.classList.add('hidden');
    const count = toggle.dataset.count || 0;
    toggle.innerHTML = `<i class="far fa-comment"></i> ${count} comments`;
  }
}

const collapsedThreads = new Set();   // top-level comment ids whose replies are hidden

function reloadComments(postId) {
  const section = $(`[data-post-id="${postId}"] .comments-section`);
  if (section && !section.classList.contains('hidden')) loadComments(postId, section, section.dataset.sort || 'newest');
}

async function loadComments(postId, section, sort = 'newest') {
  section.dataset.sort = sort;
  const seq = (section._seq = (section._seq || 0) + 1);
  section.innerHTML = '<div style="color:var(--muted);padding:8px">Loading comments...</div>';
  try {
    const data = await api(`/api/posts/${postId}/comments?sort=${sort}`);
    if (section._seq !== seq) return;   // a newer reload is already in flight
    section.innerHTML = `
      <div class="comments-header">
        <span style="font-weight:600">${data.total} comments</span>
        <div class="comments-sort">
          <select>
            <option value="newest" ${sort==='newest'?'selected':''}>Newest</option>
            <option value="top" ${sort==='top'?'selected':''}>Top</option>
            <option value="oldest" ${sort==='oldest'?'selected':''}>Oldest</option>
          </select>
        </div>
      </div>
      <div class="comments-list"></div>
      <form class="reply-form new-comment">
        <input type="text" placeholder="Write a comment..." required>
        <button type="submit">Post</button>
      </form>
    `;
    const list = section.querySelector('.comments-list');
    data.comments.forEach(c => list.append(renderComment(c, postId)));
    section.querySelector('.comments-sort select').addEventListener('change', (e) => {
      loadComments(postId, section, e.target.value);
    });
    section.querySelector('.new-comment').addEventListener('submit', async (e) => {
      e.preventDefault();
      const content = e.target.querySelector('input').value.trim();
      if (!content) return;
      try {
        await api(`/api/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ content }) });
        e.target.querySelector('input').value = '';
        reloadComments(postId);
      } catch (err) { alert(err.message); }
    });
  } catch (err) {
    section.innerHTML = `<div class="error">${err.message}</div>`;
  }
}

function renderComment(c, postId) {
  const wrap = document.createElement('div');
  wrap.className = 'comment';
  const canDel = canModify(c.author.id);
  const replyCount = (c.replies && c.replies.length) || 0;
  const collapsed = replyCount > 0 && collapsedThreads.has(c.id);
  const repliesLabel = (hidden) => hidden ? `View ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}` : 'Hide replies';
  wrap.innerHTML = `
    <div class="avatar" style="width:32px;height:32px;font-size:0.85rem">${(c.author.username||'?')[0].toUpperCase()}</div>
    <div class="comment-body">
      <div class="comment-author">${escape(c.author.username)}</div>
      <div class="comment-content">${escape(c.content)}</div>
      <div class="comment-meta">
        <span>${timeAgo(c.createdAt)}</span>
        ${canDel ? '<span class="delete-comment">Delete</span>' : ''}
        <span class="reply-btn">Reply</span>
        ${replyCount ? `<span class="toggle-replies">${repliesLabel(collapsed)}</span>` : ''}
      </div>
      ${replyCount ? `<div class="comment-replies ${collapsed ? 'hidden' : ''}"></div>` : ''}
    </div>
  `;
  if (c.replies?.length) {
    const repliesEl = wrap.querySelector('.comment-replies');
    c.replies.forEach(r => repliesEl.append(renderComment(r, postId)));
  }
  wrap.querySelector('.toggle-replies')?.addEventListener('click', (e) => {
    const box = wrap.querySelector('.comment-replies');
    const nowHidden = box.classList.toggle('hidden');
    if (nowHidden) collapsedThreads.add(c.id); else collapsedThreads.delete(c.id);
    e.target.textContent = repliesLabel(nowHidden);
  });
  wrap.querySelector('.delete-comment')?.addEventListener('click', () => deleteComment(c.id, postId));
  wrap.querySelector('.reply-btn')?.addEventListener('click', () => {
    const form = document.createElement('form');
    form.className = 'reply-form';
    form.innerHTML = `<input type="text" placeholder="Reply to ${escape(c.author.username)}..." required><button type="submit">Reply</button>`;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const content = form.querySelector('input').value.trim();
      if (!content) return;
      try {
        await api(`/api/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ content, parent: c.id }) });
        form.remove();
        collapsedThreads.delete(c.id);            // make sure the new reply is visible
        if (c.parent) collapsedThreads.delete(c.parent);
        reloadComments(postId);
      } catch (err) { alert(err.message); }
    });
    wrap.querySelector('.comment-body').append(form);
    form.querySelector('input').focus();
  });
  return wrap;
}

async function deleteComment(id, postId) {
  if (!confirm('Delete this comment?')) return;
  try {
    await api(`/api/comments/${id}`, { method: 'DELETE' });
    reloadComments(postId);
  } catch (err) {
    alert(err.message);
  }
}

// --- Helpers ---
function escape(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({'&':'&','<':'<','>':'>','"':'"',"'":'&#39;'}[c]));
}
function timeAgo(date) {
  const s = Math.floor((Date.now() - new Date(date)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s/60) + 'm';
  if (s < 86400) return Math.floor(s/3600) + 'h';
  if (s < 604800) return Math.floor(s/86400) + 'd';
  return new Date(date).toLocaleDateString();
}

// --- Push Notifications ---
let pushListenersAdded = false;
async function registerPush() {
  console.log('registerPush called, has token:', !!token, 'Capacitor:', !!window.Capacitor);
  if (!token) return;
  if (!window.Capacitor || !window.Capacitor.Plugins || !window.Capacitor.Plugins.PushNotifications) {
    console.log('PushNotifications plugin not available');
    return;
  }
  try {
    const PushNotifications = window.Capacitor.Plugins.PushNotifications;

    let perm = await PushNotifications.checkPermissions();
    console.log('Permission status:', perm);
    if (perm.receive !== 'granted') {
      perm = await PushNotifications.requestPermissions();
      console.log('Permission after request:', perm);
    }
    if (perm.receive !== 'granted') {
      console.log('Notification permission denied');
      return;
    }

    if (!pushListenersAdded) {
      pushListenersAdded = true;

      PushNotifications.addListener('registration', async (tokenObj) => {
        console.log('Got FCM token:', tokenObj.value);
        try {
          await api('/api/auth/device', {
            method: 'POST',
            body: JSON.stringify({ token: tokenObj.value })
          });
          console.log('Device token saved to server');
        } catch (e) {
          console.error('Failed to save token', e);
        }
      });

      PushNotifications.addListener('registrationError', (err) => {
        console.error('Registration error', err);
      });

      PushNotifications.addListener('pushNotificationReceived', (notification) => {
        console.log('Notification received', notification);
        syncNewPosts();   // app is open: make sure the new post is in the feed
      });

      PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const data = (action.notification && action.notification.data) || {};
        if (data.postId) openPostFromNotification(data.postId);
      });
    }

    await PushNotifications.register();
  } catch (err) {
    console.error('registerPush error', err);
  }
}

function openLightbox(url) {
  let lb = document.getElementById('lightbox');
  if (!lb) {
    lb = document.createElement('div');
    lb.id = 'lightbox';
    lb.innerHTML = '<img><span class="lb-close">&times;</span>';
    lb.addEventListener('click', () => lb.classList.remove('open'));
    document.body.appendChild(lb);
  }
  lb.querySelector('img').src = url;
  lb.classList.add('open');
}

function highlightPost(postId) {
  // Try a few times in case the feed is still loading
  let attempts = 0;
  const tryHighlight = () => {
    const el = document.querySelector(`[data-post-id="${postId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('highlight-glow');
      setTimeout(() => el.classList.remove('highlight-glow'), 4000);
      return;
    }
    if (attempts++ < 10) setTimeout(tryHighlight, 300);
  };
  tryHighlight();
}

// Start
checkAuth();  if (section.classList.contains('hidden')) {
    section.classList.remove('hidden');
    loadComments(postId, section, 'newest');
    toggle.innerHTML = `<i class="fas fa-chevron-up"></i> Hide comments`;
  } else {
    section.classList.add('hidden');
    const count = toggle.dataset.count || 0;
    toggle.innerHTML = `<i class="far fa-comment"></i> ${count} comments`;
  }
}

const collapsedThreads = new Set();   // top-level comment ids whose replies are hidden

function reloadComments(postId) {
  const section = $(`[data-post-id="${postId}"] .comments-section`);
  if (section && !section.classList.contains('hidden')) loadComments(postId, section, section.dataset.sort || 'newest');
}

async function loadComments(postId, section, sort = 'newest') {
  section.dataset.sort = sort;
  const seq = (section._seq = (section._seq || 0) + 1);
  section.innerHTML = '<div style="color:var(--muted);padding:8px">Loading comments...</div>';
  try {
    const data = await api(`/api/posts/${postId}/comments?sort=${sort}`);
    if (section._seq !== seq) return;   // a newer reload is already in flight
    section.innerHTML = `
      <div class="comments-header">
        <span style="font-weight:600">${data.total} comments</span>
        <div class="comments-sort">
          <select>
            <option value="newest" ${sort==='newest'?'selected':''}>Newest</option>
            <option value="top" ${sort==='top'?'selected':''}>Top</option>
            <option value="oldest" ${sort==='oldest'?'selected':''}>Oldest</option>
          </select>
        </div>
      </div>
      <div class="comments-list"></div>
      <form class="reply-form new-comment">
        <input type="text" placeholder="Write a comment..." required>
        <button type="submit">Post</button>
      </form>
    `;
    const list = section.querySelector('.comments-list');
    data.comments.forEach(c => list.append(renderComment(c, postId)));
    section.querySelector('.comments-sort select').addEventListener('change', (e) => {
      loadComments(postId, section, e.target.value);
    });
    section.querySelector('.new-comment').addEventListener('submit', async (e) => {
      e.preventDefault();
      const content = e.target.querySelector('input').value.trim();
      if (!content) return;
      try {
        await api(`/api/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ content }) });
        e.target.querySelector('input').value = '';
        reloadComments(postId);
      } catch (err) { alert(err.message); }
    });
  } catch (err) {
    section.innerHTML = `<div class="error">${err.message}</div>`;
  }
}

function renderComment(c, postId) {
  const wrap = document.createElement('div');
  wrap.className = 'comment';
  const canDel = canModify(c.author.id);
  const replyCount = (c.replies && c.replies.length) || 0;
  const collapsed = replyCount > 0 && collapsedThreads.has(c.id);
  const repliesLabel = (hidden) => hidden ? `View ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}` : 'Hide replies';
  wrap.innerHTML = `
    <div class="avatar" style="width:32px;height:32px;font-size:0.85rem">${(c.author.username||'?')[0].toUpperCase()}</div>
    <div class="comment-body">
      <div class="comment-author">${escape(c.author.username)}</div>
      <div class="comment-content">${escape(c.content)}</div>
      <div class="comment-meta">
        <span>${timeAgo(c.createdAt)}</span>
        ${canDel ? '<span class="delete-comment">Delete</span>' : ''}
        <span class="reply-btn">Reply</span>
        ${replyCount ? `<span class="toggle-replies">${repliesLabel(collapsed)}</span>` : ''}
      </div>
      ${replyCount ? `<div class="comment-replies ${collapsed ? 'hidden' : ''}"></div>` : ''}
    </div>
  `;
  if (c.replies?.length) {
    const repliesEl = wrap.querySelector('.comment-replies');
    c.replies.forEach(r => repliesEl.append(renderComment(r, postId)));
  }
  wrap.querySelector('.toggle-replies')?.addEventListener('click', (e) => {
    const box = wrap.querySelector('.comment-replies');
    const nowHidden = box.classList.toggle('hidden');
    if (nowHidden) collapsedThreads.add(c.id); else collapsedThreads.delete(c.id);
    e.target.textContent = repliesLabel(nowHidden);
  });
  wrap.querySelector('.delete-comment')?.addEventListener('click', () => deleteComment(c.id, postId));
  wrap.querySelector('.reply-btn')?.addEventListener('click', () => {
    const form = document.createElement('form');
    form.className = 'reply-form';
    form.innerHTML = `<input type="text" placeholder="Reply to ${escape(c.author.username)}..." required><button type="submit">Reply</button>`;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const content = form.querySelector('input').value.trim();
      if (!content) return;
      try {
        await api(`/api/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ content, parent: c.id }) });
        form.remove();
        collapsedThreads.delete(c.id);            // make sure the new reply is visible
        if (c.parent) collapsedThreads.delete(c.parent);
        reloadComments(postId);
      } catch (err) { alert(err.message); }
    });
    wrap.querySelector('.comment-body').append(form);
    form.querySelector('input').focus();
  });
  return wrap;
}

async function deleteComment(id, postId) {
  if (!confirm('Delete this comment?')) return;
  try {
    await api(`/api/comments/${id}`, { method: 'DELETE' });
    reloadComments(postId);
  } catch (err) {
    alert(err.message);
  }
}

// --- Helpers ---
function escape(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({'&':'&','<':'<','>':'>','"':'"',"'":'&#39;'}[c]));
}
function timeAgo(date) {
  const s = Math.floor((Date.now() - new Date(date)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s/60) + 'm';
  if (s < 86400) return Math.floor(s/3600) + 'h';
  if (s < 604800) return Math.floor(s/86400) + 'd';
  return new Date(date).toLocaleDateString();
}

// --- Push Notifications ---
let pushListenersAdded = false;
async function registerPush() {
  console.log('registerPush called, has token:', !!token, 'Capacitor:', !!window.Capacitor);
  if (!token) return;
  if (!window.Capacitor || !window.Capacitor.Plugins || !window.Capacitor.Plugins.PushNotifications) {
    console.log('PushNotifications plugin not available');
    return;
  }
  try {
    const PushNotifications = window.Capacitor.Plugins.PushNotifications;

    let perm = await PushNotifications.checkPermissions();
    console.log('Permission status:', perm);
    if (perm.receive !== 'granted') {
      perm = await PushNotifications.requestPermissions();
      console.log('Permission after request:', perm);
    }
    if (perm.receive !== 'granted') {
      console.log('Notification permission denied');
      return;
    }

    if (!pushListenersAdded) {
      pushListenersAdded = true;

      PushNotifications.addListener('registration', async (tokenObj) => {
        console.log('Got FCM token:', tokenObj.value);
        try {
          await api('/api/auth/device', {
            method: 'POST',
            body: JSON.stringify({ token: tokenObj.value })
          });
          console.log('Device token saved to server');
        } catch (e) {
          console.error('Failed to save token', e);
        }
      });

      PushNotifications.addListener('registrationError', (err) => {
        console.error('Registration error', err);
      });

      PushNotifications.addListener('pushNotificationReceived', (notification) => {
        console.log('Notification received', notification);
        syncNewPosts();   // app is open: make sure the new post is in the feed
      });

      PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const data = (action.notification && action.notification.data) || {};
        if (data.postId) openPostFromNotification(data.postId);
      });
    }

    await PushNotifications.register();
  } catch (err) {
    console.error('registerPush error', err);
  }
}

function openLightbox(url) {
  let lb = document.getElementById('lightbox');
  if (!lb) {
    lb = document.createElement('div');
    lb.id = 'lightbox';
    lb.innerHTML = '<img><span class="lb-close">&times;</span>';
    lb.addEventListener('click', () => lb.classList.remove('open'));
    document.body.appendChild(lb);
  }
  lb.querySelector('img').src = url;
  lb.classList.add('open');
}

function highlightPost(postId) {
  // Try a few times in case the feed is still loading
  let attempts = 0;
  const tryHighlight = () => {
    const el = document.querySelector(`[data-post-id="${postId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('highlight-glow');
      setTimeout(() => el.classList.remove('highlight-glow'), 4000);
      return;
    }
    if (attempts++ < 10) setTimeout(tryHighlight, 300);
  };
  tryHighlight();
}

// Start
checkAuth();
