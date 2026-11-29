const AVATAR = "https://www.avatar.nmchv.ru/";

export function setupAvatarEditor(state) {
  const openButton = document.querySelector("#avatar-open");
  const saveButton = document.querySelector("#avatar-save");
  const editor = document.querySelector("#avatar-editor");
  const stage = document.querySelector("#avatar-stage");
  const panel = document.querySelector("#avatar-customizer");
  const status = document.querySelector("#avatar-status");
  let viewer = null;
  let ownerId = null;
  let generation = 0;

  function close() {
    generation += 1;
    viewer?.destroy();
    viewer = null;
    ownerId = null;
    stage.replaceChildren();
    panel.replaceChildren();
    editor.hidden = true;
    saveButton.hidden = true;
    openButton.hidden = false;
    openButton.disabled = !state.user;
    status.textContent = "";
  }

  async function open() {
    if (!state.client || !state.user) return;
    const userId = state.user.id;
    const current = ++generation;
    openButton.disabled = true;
    status.textContent = "Загрузка редактора…";
    try {
      const { data, error } = await state.client.from("profiles")
        .select("avatar_config").eq("id", userId).maybeSingle();
      if (error) throw error;

      if (!document.querySelector("#avatar-editor-css")) {
        const link = document.createElement("link");
        link.id = "avatar-editor-css";
        link.rel = "stylesheet";
        link.href = AVATAR + "embed/v1/customizer.css";
        document.head.append(link);
      }
      const avatar = await import(AVATAR + "embed/v1/avatar.js");
      if (current !== generation) return;

      editor.hidden = false;
      let customizer = null;
      const created = await avatar.createAvatarViewer(stage, {
        assetsBase: AVATAR,
        config: data?.avatar_config ?? avatar.DEFAULT_CONFIG,
        onChange: (config) => customizer?.update(config),
        onLoading: (busy) => customizer?.setBusy(busy),
        onError: (loadError) => { console.warn(loadError); status.textContent = "Не удалось загрузить часть 3D-модели."; }
      });
      if (current !== generation) { created.destroy(); return; }
      viewer = created;
      ownerId = userId;
      customizer = avatar.createCustomizer(panel, viewer.getConfig(),
        (category, id) => { void viewer?.setPart(category, id); }, AVATAR + "models/");
      openButton.hidden = true;
      saveButton.hidden = false;
      status.textContent = "";
    } catch (loadError) {
      console.error(loadError);
      if (current !== generation) return;
      close();
      status.textContent = "Не удалось открыть редактор аватара.";
    }
  }

  async function save() {
    if (!viewer || state.user?.id !== ownerId) return;
    saveButton.disabled = true;
    status.textContent = "Сохранение…";
    try {
      const { error } = await state.client.from("profiles")
        .update({ avatar_config: viewer.getConfig() })
        .eq("id", ownerId)
        .select("id").single();
      if (error) throw error;
      status.textContent = "Аватар сохранён.";
    } catch (saveError) {
      console.error(saveError);
      status.textContent = "Не удалось сохранить аватар.";
    } finally {
      saveButton.disabled = false;
    }
  }

  openButton.addEventListener("click", open);
  saveButton.addEventListener("click", save);

  return {
    // вызывается при каждом обновлении профиля: вход, выход, смена пользователя
    sync() {
      if (ownerId && state.user?.id !== ownerId) close();
      else if (!state.user) close();
      else if (!viewer && status.textContent === "") openButton.disabled = false;
    }
  };
}
