// WebMCP Translator Kit — Popup Module: Favorite Actions
// Encapsulates the atomic favorite/reasoning request and response validation.

export async function sendFavoriteToggleRequest({
  scopeKey,
  model,
  favorite,
  reasoningEffort,
  currentUiLocale,
  t,
  getSettingsNotLoadedMsg,
  isSettingsLoaded = () => true
}) {
  if (!isSettingsLoaded()) throw new Error(getSettingsNotLoadedMsg());
  if (typeof favorite !== 'boolean') throw new Error(t(currentUiLocale, 'err_favorite_invalid'));

  const favoriteToggle = { scopeKey, model, favorite };
  if (reasoningEffort !== undefined) favoriteToggle.reasoningEffort = reasoningEffort;
  const settings = { favoriteToggle };

  const response = await new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ action: 'SAVE_SETTINGS', settings }, (value) => {
        const lastError = chrome.runtime.lastError;
        resolve(lastError ? { error: { message: lastError.message } } : value);
      });
    } catch (err) {
      resolve({ error: { message: String((err && err.message) || err) } });
    }
  });
  if (!response || response.error) {
    throw new Error(response?.error?.message || t(currentUiLocale, 'err_favorite_save_failed'));
  }
  const result = response.favoriteToggle;
  if (result?.scopeKey !== scopeKey || !Array.isArray(result.favorites)) {
    throw new Error(t(currentUiLocale, 'err_favorite_response_invalid'));
  }
  return result;
}
