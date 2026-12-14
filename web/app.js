'use strict';

// Клиентский портал студии «Контур»: вход, сеанс, список заявок, создание и карточка заявки.
// Все данные берутся с сервера (GET/POST /api/...), cookie ведает браузер,
// в localStorage ничего не хранится, демо-массивов нет.

const state = { user: null, requests: [], selected: null, detail: null, pending: null };

const labels = { new: 'Новая', in_progress: 'В работе', done: 'Готово' };
const roleText = { client: 'Клиент портала', operator: 'Оператор студии' };

// Ошибка поля сервера → элемент формы.
const fieldIds = {
  'login-form': { login: 'login', password: 'password' },
  'register-form': { login: 'reg-login', email: 'reg-email', password: 'reg-password', password_repeat: 'reg-password-repeat' },
  'code-form': { code: 'code' },
  'create-form': { title: 'title', body: 'body' },
  'message-form': { text: 'text' }
};

const $ = (id) => document.getElementById(id);
const dateText = (value) => new Date(value * 1000).toLocaleString('ru-RU');

function notice(text, isError) {
  const box = $('notice');
  box.textContent = text;
  box.dataset.error = String(Boolean(isError));
}

function clearErrors() {
  document.querySelectorAll('.error').forEach((node) => { node.textContent = ''; });
}

function showError(error, formId) {
  const map = fieldIds[formId] || {};
  const targetId = error.field && map[error.field] ? map[error.field] + '-error' : formId + '-error';
  const box = $(targetId);
  if (box) {
    box.textContent = error.message;
    if (error.field && map[error.field]) $(map[error.field]).focus();
  } else {
    notice(error.message, true);
  }
}

async function api(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  const options = {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: controller.signal,
    headers: {}
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  try {
    const response = await fetch('/api' + path, options);
    let data = null;
    try { data = await response.json(); } catch (error) { data = null; }
    if (!response.ok) {
      // Сеанс кончился (но не при самой попытке входа): кабинет закрываем,
      // показанные данные предыдущего пользователя убираем.
      const sessionClosed = response.status === 401 && path !== '/me' && path !== '/login';
      if (sessionClosed) {
        closeCabinet();
        notice('Сеанс завершён. Войдите снова.', true);
      }
      const failure = new Error((data && data.error) || 'Запрос не выполнен. Попробуйте ещё раз.');
      failure.field = data && data.field;
      failure.status = response.status;
      failure.sessionClosed = sessionClosed;
      throw failure;
    }
    return data || {};
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError) {
      throw new Error('Нет ответа сервера. Проверьте, что окно «Запустить.cmd» открыто, и повторите действие. Введённые данные сохранены.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Пока запрос выполняется, кнопка формы заблокирована.
// При ошибке текст формы не стирается: сброс происходит только после успеха.
async function formAction(form, action) {
  clearErrors();
  const button = form.querySelector('button');
  if (button) button.disabled = true;
  try {
    await action();
  } catch (error) {
    // Ошибку сеанса уже показал api() вместе с закрытием кабинета,
    // остальные (включая неверный вход) — рядом с формой, текст не стираем.
    if (!error.sessionClosed) showError(error, form.id);
  } finally {
    if (button) button.disabled = false;
  }
}

/* ---------- экраны ---------- */

function showTab(name) {
  const isLogin = name === 'login';
  $('panel-login').hidden = !isLogin;
  $('panel-register').hidden = isLogin;
  $('panel-code').hidden = true;
  $('tab-login').setAttribute('aria-selected', String(isLogin));
  $('tab-register').setAttribute('aria-selected', String(!isLogin));
  clearErrors();
}

// Шаг кода после успешной заявки на регистрацию: показываем, куда ушло письмо.
function showCodeStep(pending) {
  state.pending = pending;
  $('panel-login').hidden = true;
  $('panel-register').hidden = true;
  $('panel-code').hidden = false;
  $('tab-login').setAttribute('aria-selected', 'false');
  $('tab-register').setAttribute('aria-selected', 'false');
  $('code-target').textContent = 'Код отправлен на ' + pending.email + '.';
  const hint = $('code-delivery');
  if (pending.delivery === 'spool') {
    hint.hidden = false;
    hint.textContent = 'Почта не настроена, поэтому письмо сохранено в локальном ящике: папка runtime/mail рядом с server.py. Откройте самый новый файл .eml — внутри логин и код.';
  } else if (pending.delivery === 'smtp') {
    hint.hidden = false;
    hint.textContent = 'Письмо ушло через настроенный почтовый сервер. Проверьте входящие.';
  } else if (pending.delivery === 'spool-failed') {
    hint.hidden = false;
    hint.textContent = 'Почтовый сервер не принял письмо. Оно сохранено в runtime/mail — откройте самый новый .eml. Проверьте настройки SMTP (переменные PORTAL_SMTP_*) и адрес отправителя.';
  } else {
    hint.hidden = true;
    hint.textContent = '';
  }
  $('code').value = '';
  clearErrors();
  $('code').focus();
}

function enter(user) {
  state.user = user;
  state.requests = [];
  state.selected = null;
  state.detail = null;
  $('auth-view').hidden = true;
  $('dashboard').hidden = false;
  $('logout').hidden = false;
  $('identity').textContent = user.label;
  $('dash-title').textContent = user.role === 'operator' ? 'Заявки клиентов' : 'Мои заявки';
  $('new-request').hidden = user.role !== 'client';
  $('users-panel').hidden = user.role !== 'operator';
  $('users-body').replaceChildren();
  $('users-state').textContent = '';
  $('create-panel').hidden = true;
  $('detail').hidden = true;
  $('password').value = '';
  clearErrors();
}

function closeCabinet() {
  state.user = null;
  state.requests = [];
  state.selected = null;
  state.detail = null;
  state.pending = null;
  $('auth-view').hidden = false;
  $('dashboard').hidden = true;
  $('logout').hidden = true;
  $('identity').textContent = '';
  $('request-list').replaceChildren();
  $('list-state').textContent = '';
  $('detail').hidden = true;
  $('create-panel').hidden = true;
  $('detail-title').textContent = '';
  $('detail-status').textContent = '';
  $('detail-body').textContent = '';
  $('detail-meta').textContent = '';
  $('owner').textContent = '';
  $('history').replaceChildren();
  $('messages').replaceChildren();
  $('message-form').reset();
  $('closed').hidden = true;
  $('create-form').reset();
  $('filter').value = '';
  $('register-form').reset();
  $('code').value = '';
  $('users-body').replaceChildren();
  $('users-state').textContent = '';
  $('login-form').reset();
  clearErrors();
  showTab('login');
  $('login').focus();
}

/* ---------- кабинет: список и карточка ---------- */

function badge(status) {
  const span = document.createElement('span');
  span.className = 'badge';
  span.dataset.status = status;
  span.textContent = labels[status] || status;
  return span;
}

function renderList() {
  const list = $('request-list');
  list.replaceChildren();
  // Фильтр — только нарезка списка, уже разрешённого сервером для этого сеанса.
  // Никаких новых запросов и параметров владельца: сервер сам ограничивает список.
  const filter = $('filter').value;
  const visible = state.requests.filter((item) => !filter || item.status === filter);
  if (!state.requests.length) {
    $('list-state').textContent = state.user && state.user.role === 'operator'
      ? 'Заявок клиентов пока нет.'
      : 'Здесь пока нет заявок. Нажмите «Новая заявка», чтобы создать первую.';
    return;
  }
  if (!visible.length) {
    $('list-state').textContent = 'С этим статусом ничего не найдено. Выберите «Все статусы» или другой статус.';
    return;
  }
  $('list-state').textContent = 'Найдено: ' + visible.length + ' из ' + state.requests.length;
  for (const item of visible) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'request-item';
    button.setAttribute('aria-current', String(item.id === state.selected));
    const title = document.createElement('strong');
    title.textContent = '#' + item.id + ' · ' + item.title;
    const meta = document.createElement('small');
    meta.textContent = (state.user && state.user.role === 'operator' ? item.owner_label + ' · ' : '') + dateText(item.updated_at);
    button.append(title, badge(item.status), meta);
    button.addEventListener('click', () => {
      openRequest(item.id).catch((error) => {
        if (error.status !== 401) notice(error.message, true);
      });
    });
    list.append(button);
  }
}

async function openRequest(id) {
  const data = await api('/requests/' + id);
  state.selected = id;
  state.detail = data;
  renderList();

  const request = data.request;
  $('create-panel').hidden = true;
  $('detail').hidden = false;
  $('detail-title').textContent = 'Заявка #' + request.id + ' · ' + request.title;
  $('detail-status').textContent = labels[request.status] || request.status;
  $('detail-status').dataset.status = request.status;
  $('detail-body').textContent = request.body;
  $('detail-meta').textContent = 'Создана: ' + dateText(request.created_at) + ' · Обновлена: ' + dateText(request.updated_at);
  $('owner').textContent = 'Заявитель: ' + request.owner_label;

  // История статусов: только чтение. Весь текст — через textContent, HTML не исполняется.
  const history = $('history');
  history.replaceChildren();
  for (const entry of data.history) {
    const item = document.createElement('li');
    item.textContent = (labels[entry.status] || entry.status) + ' · ' + entry.actor_label + ' · ' + dateText(entry.created_at);
    history.append(item);
  }

  const messages = $('messages');
  messages.replaceChildren();
  if (!data.messages.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Сообщений пока нет. Задайте вопрос по этой заявке.';
    messages.append(empty);
  }
  for (const message of data.messages) {
    const article = document.createElement('article');
    article.className = 'message';
    const author = document.createElement('strong');
    author.textContent = message.author_label;
    const text = document.createElement('p');
    text.textContent = message.text;
    const time = document.createElement('small');
    time.textContent = dateText(message.created_at);
    article.append(author, text, time);
    messages.append(article);
  }

  // Клиент статус не меняет. У «Готово» форма сообщения скрыта, переписка — для чтения.
  $('message-form').hidden = request.status === 'done';
  $('closed').hidden = request.status !== 'done';
}

/* ---------- кабинет: панель пользователей (только оператор) ---------- */

async function loadUsers() {
  $('users-state').textContent = 'Загружаем список пользователей…';
  try {
    const data = await api('/users');
    renderUsers(data.users || []);
    $('users-state').textContent = 'Всего входов: ' + (data.users || []).length;
  } catch (error) {
    if (error.status !== 401) $('users-state').textContent = 'Не удалось получить список: ' + error.message;
  }
}

function renderUsers(users) {
  const body = $('users-body');
  body.replaceChildren();
  for (const item of users) {
    const row = document.createElement('tr');

    const login = document.createElement('td');
    login.textContent = item.login;

    const label = document.createElement('td');
    label.textContent = item.label;

    const roleCell = document.createElement('td');
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Роль для ' + item.login);
    for (const [value, text] of [['client', 'Клиент'], ['operator', 'Оператор']]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      option.selected = item.role === value;
      select.append(option);
    }
    roleCell.append(select);

    const mail = document.createElement('td');
    mail.textContent = item.email || '—';

    const total = document.createElement('td');
    total.textContent = String(item.requests || 0);

    const actions = document.createElement('td');
    actions.className = 'row-actions';

    const save = document.createElement('button');
    save.type = 'button';
    save.textContent = 'Сохранить роль';
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        await api('/users/' + item.id + '/role', { role: select.value });
        notice('Роль пользователя ' + item.login + ' обновлена.');
        await loadUsers();
      } catch (error) {
        if (!error.sessionClosed) notice(error.message, true);
      } finally {
        save.disabled = false;
      }
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Удалить';
    remove.addEventListener('click', async () => {
      if (!window.confirm('Удалить вход ' + item.login + '? Действие необратимо.')) return;
      remove.disabled = true;
      try {
        await api('/users/' + item.id + '/delete', {});
        notice('Пользователь ' + item.login + ' удалён.');
        await loadUsers();
      } catch (error) {
        if (!error.sessionClosed) notice(error.message, true);
      } finally {
        remove.disabled = false;
      }
    });

    actions.append(save, remove);
    row.append(login, label, roleCell, mail, total, actions);
    body.append(row);
  }
}

async function refresh() {
  $('list-state').textContent = 'Загружаем список…';
  try {
    const data = await api('/requests');
    state.requests = data.requests || [];
    renderList();
    if (state.selected && state.requests.some((item) => item.id === state.selected)) {
      await openRequest(state.selected);
    } else if (state.selected) {
      state.selected = null;
      state.detail = null;
      $('detail').hidden = true;
    }
    if (state.user && state.user.role === 'operator') await loadUsers();
  } catch (error) {
    $('list-state').textContent = 'Не удалось загрузить список: ' + error.message;
    throw error;
  }
}

/* ---------- действия ---------- */

$('tab-login').addEventListener('click', () => showTab('login'));
$('tab-register').addEventListener('click', () => showTab('register'));
$('code-back').addEventListener('click', () => {
  state.pending = null;
  showTab('login');
  notice('');
});

$('register-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  formAction(form, async () => {
    // Сервер проверит поля, создаст код и отправит письмо (или сохранит в runtime/mail).
    const data = await api('/register', {
      login: $('reg-login').value.trim(),
      email: $('reg-email').value.trim(),
      password: $('reg-password').value,
      password_repeat: $('reg-password-repeat').value
    });
    showCodeStep({ login: $('reg-login').value.trim().toLowerCase(), email: data.email, delivery: data.delivery });
  });
});

$('code-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const pending = state.pending;
  if (!pending) {
    showTab('login');
    return;
  }
  const form = event.currentTarget;
  formAction(form, async () => {
    const data = await api('/register/verify', { login: pending.login, code: $('code').value.trim() });
    state.pending = null;
    showTab('login');
    enter(data.user);
    notice('Регистрация подтверждена. Вы вошли в портал.');
    await refresh();
  });
});

$('login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const login = $('login').value.trim();
  const password = $('password').value;
  formAction(form, async () => {
    const data = await api('/login', { login, password });
    enter(data.user);
    notice('Вход выполнен.');
    await refresh();
  });
});

$('logout').addEventListener('click', async () => {
  const button = $('logout');
  button.disabled = true;
  try {
    await api('/logout', {});
    closeCabinet();
    notice('Вы вышли из портала. Подтверждение входа отозвано на сервере.');
  } catch (error) {
    if (error.status === 401) {
      closeCabinet();
      notice('Сеанс уже был завершён. Войдите снова.');
    } else {
      // Сервер недоступен: кабинет не закрываем, чтобы не притворяться успешным выходом.
      notice(error.message, true);
    }
  } finally {
    button.disabled = false;
  }
});

$('new-request').addEventListener('click', () => {
  state.selected = null;
  state.detail = null;
  $('detail').hidden = true;
  $('create-panel').hidden = false;
  renderList();
  $('title').focus();
});

$('create-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  formAction(form, async () => {
    // Серверу уходят только title и body: владельца и начальный статус задаёт сервер.
    const data = await api('/requests', {
      title: $('title').value.trim(),
      body: $('body').value.trim()
    });
    $('create-form').reset();
    notice('Заявка #' + data.id + ' сохранена.');
    await refresh();
    await openRequest(data.id);
  });
});

$('message-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const target = state.selected;
  if (!target) return;
  const form = event.currentTarget;
  formAction(form, async () => {
    // Единственное поле text; длину от 1 до 1000 после trim проверяет сервер.
    await api('/requests/' + target + '/messages', { text: $('text').value.trim() });
    $('message-form').reset();
    notice('Сообщение сохранено.');
    await openRequest(target);
  });
});

$('refresh').addEventListener('click', async () => {
  const button = $('refresh');
  button.disabled = true;
  try {
    await refresh();
    notice('Список обновлён.');
  } catch (error) {
    if (!error.sessionClosed) notice(error.message, true);
  } finally {
    button.disabled = false;
  }
});

// Фильтр меняет только отображение списка; выбранный вариант сохраняется
// при обновлении списка и после действий, до перезагрузки страницы.
$('filter').addEventListener('change', renderList);

/* ---------- старт: сначала проверяем действующий сеанс ---------- */

api('/me')
  .then(async (data) => {
    enter(data.user);
    notice('Сеанс восстановлен: вы всё ещё вошли.');
    await refresh();
  })
  .catch((error) => {
    // 401 — обычный экран входа, ошибкой не считаем.
    if (error.status !== 401) notice(error.message, true);
    $('login').focus();
  });
