(() => {
  const script = document.currentScript;
  const storageKey = script?.dataset.storageKey || 'sb-auaespbjskmbmaylnevr-auth-token';
  const isProvider = script?.dataset.role === 'provider';
  const supabaseUrl = 'https://auaespbjskmbmaylnevr.supabase.co';
  const publishableKey = 'sb_publishable_LW6x33mJYfznN5VMzO0Qlg_bMpazVVC';
  const loginUrl = 'https://www.login.nmchv.ru/';
  const functionUrl = `${supabaseUrl}/functions/v1/nmchv-sso`;
  const redirectUris = new Set([
    'https://www.nmchv.ru/',
    'https://www.admin.nmchv.ru/',
    'https://www.appointment.nmchv.ru/',
    'https://www.avatar.nmchv.ru/',
    'https://www.exam.nmchv.ru/',
    'https://www.forms.nmchv.ru/',
    'https://www.game.nmchv.ru/',
    'https://www.geotrainer.nmchv.ru/',
    'https://www.teacher.nmchv.ru/',
    'https://www.tutor.nmchv.ru/',
    'https://www.wiki.nmchv.ru/',
    'http://localhost:5173/',
    'http://127.0.0.1:4173/',
    'http://127.0.0.1:8765/',
    'http://127.0.0.1:8766/'
  ]);
  const sessionKey = 'nmchv.sso.flow';
  let completing = false;

  function displayError(message) {
    let node = document.getElementById('nmchv-sso-error');
    if (!node) {
      node = document.createElement('p');
      node.id = 'nmchv-sso-error';
      node.setAttribute('role', 'alert');
      node.style.cssText = 'position:fixed;z-index:2147483647;left:16px;right:16px;bottom:16px;margin:0;padding:14px 18px;border:1px solid #c33;border-radius:12px;background:#1a1011;color:#fff;font:500 14px/1.5 system-ui,sans-serif';
      document.body.append(node);
    }
    node.textContent = message;
  }

  function getProviderRequest() {
    const params = new URLSearchParams(location.search);
    return {
      redirectUri: params.get('sso_redirect'),
      state: params.get('sso_state')
    };
  }

  async function completeProviderLogin(session) {
    if (!isProvider || completing) return;
    const { redirectUri, state } = getProviderRequest();
    if (!redirectUri && !state) return;
    if (!redirectUri || !redirectUris.has(redirectUri) || !state || !/^[A-Za-z0-9_-]{32,128}$/.test(state)) {
      displayError('Ссылка единого входа недействительна. Вернитесь в сервис и начните вход ещё раз.');
      return;
    }
    if (!session?.access_token || !session?.refresh_token) return;

    completing = true;
    try {
      const response = await fetch(functionUrl, {
        method: 'POST',
        headers: {
          apikey: publishableKey,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          action: 'create',
          redirect_uri: redirectUri,
          state,
          refresh_token: session.refresh_token
        })
      });
      const result = await response.json();
      if (!response.ok || typeof result.code !== 'string' || result.state !== state) {
        throw new Error(`SSO code creation failed (${response.status})`);
      }
      const callback = new URL(redirectUri);
      callback.searchParams.set('nmchv_sso_code', result.code);
      callback.searchParams.set('nmchv_sso_state', state);
      location.replace(callback.href);
    } catch (error) {
      console.error('[NMCHV SSO] Could not create a sign-in code', error);
      displayError('Не удалось начать единый вход. Попробуйте ещё раз или войдите обычным способом.');
      completing = false;
    }
  }

  function start() {
    if (isProvider) {
      location.assign(loginUrl);
      return;
    }
    const callback = `${location.origin}/`;
    if (!redirectUris.has(callback)) {
      displayError('Для этого адреса единый вход ещё не настроен.');
      return;
    }
    const state = new Uint8Array(32);
    crypto.getRandomValues(state);
    const stateValue = Array.from(state, (value) => value.toString(16).padStart(2, '0')).join('');
    const returnTo = new URL(location.href);
    ['nmchv_sso_code', 'nmchv_sso_state'].forEach((key) => returnTo.searchParams.delete(key));
    try {
      sessionStorage.setItem(sessionKey, JSON.stringify({
        state: stateValue,
        redirectUri: callback,
        returnTo: `${returnTo.pathname}${returnTo.search}${returnTo.hash}`
      }));
    } catch (error) {
      console.error('[NMCHV SSO] Could not save sign-in state', error);
      displayError('Браузер заблокировал временное хранилище входа. Разрешите хранилище сайта и повторите попытку.');
      return;
    }
    const login = new URL(loginUrl);
    login.searchParams.set('sso_redirect', callback);
    login.searchParams.set('sso_state', stateValue);
    location.assign(login.href);
  }

  async function handleCallback() {
    if (isProvider) return;
    const params = new URLSearchParams(location.search);
    const code = params.get('nmchv_sso_code');
    if (!code) return;

    const callbackUrl = new URL(location.href);
    const stateValue = params.get('nmchv_sso_state');
    const savedRaw = sessionStorage.getItem(sessionKey);
    const cleanUrl = new URL(callbackUrl);
    cleanUrl.searchParams.delete('nmchv_sso_code');
    cleanUrl.searchParams.delete('nmchv_sso_state');
    history.replaceState(null, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);

    try {
      const saved = savedRaw ? JSON.parse(savedRaw) : null;
      if (
        !saved ||
        typeof saved.state !== 'string' ||
        typeof saved.redirectUri !== 'string' ||
        saved.state !== stateValue ||
        saved.redirectUri !== `${location.origin}/` ||
        !redirectUris.has(saved.redirectUri)
      ) {
        throw new Error('SSO state validation failed');
      }

      const response = await fetch(functionUrl, {
        method: 'POST',
        headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'exchange', code, redirect_uri: saved.redirectUri })
      });
      const result = await response.json();
      if (!response.ok || typeof result.access_token !== 'string' || typeof result.refresh_token !== 'string') {
        throw new Error(`SSO code exchange failed (${response.status})`);
      }

      const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
      const supabase = createClient(supabaseUrl, publishableKey, {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
          storageKey
        }
      });
      const { error } = await supabase.auth.setSession({
        access_token: result.access_token,
        refresh_token: result.refresh_token
      });
      if (error) throw error;

      sessionStorage.removeItem(sessionKey);
      const returnTo = typeof saved.returnTo === 'string' && saved.returnTo.startsWith('/') && !saved.returnTo.startsWith('//')
        ? saved.returnTo
        : '/';
      window.dispatchEvent(new Event('nmchv-sso-callback-complete'));
      location.replace(returnTo);
    } catch (error) {
      try {
        sessionStorage.removeItem(sessionKey);
      } catch (cleanupError) {
        console.error('[NMCHV SSO] Could not clear sign-in state', cleanupError);
      }
      console.error('[NMCHV SSO] Could not complete sign-in', error);
      displayError('Не удалось завершить единый вход. Вернитесь в сервис и повторите попытку.');
      window.dispatchEvent(new Event('nmchv-sso-callback-error'));
    }
  }

  window.NMCHV_SSO = {
    start,
    complete: completeProviderLogin,
    handleCallback
  };
  window.dispatchEvent(new Event('nmchv-sso-ready'));

  if (!isProvider) {
    document.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('[data-nmchv-sso]') : null;
      if (!button) return;
      event.preventDefault();
      start();
    });
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => handleCallback().catch((error) => {
        console.error('[NMCHV SSO] Callback handler failed', error);
        displayError('Не удалось завершить единый вход. Вернитесь в сервис и повторите попытку.');
        window.dispatchEvent(new Event('nmchv-sso-callback-error'));
      }), { once: true });
    } else {
      handleCallback().catch((error) => {
        console.error('[NMCHV SSO] Callback handler failed', error);
        displayError('Не удалось завершить единый вход. Вернитесь в сервис и повторите попытку.');
        window.dispatchEvent(new Event('nmchv-sso-callback-error'));
      });
    }
  }
})();
