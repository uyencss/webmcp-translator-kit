// WebMCP Translator Kit — Background Module: Favorite Models & Reasoning Preferences
// Applies atomic favorite toggles plus optional per-model reasoning presets.

import { normalizeReasoningEffort } from '../../reasoning.mjs';

export function applyFavoriteTogglePatch({
  mergedRaw,
  favoriteToggle,
  normalizeBaseURLKey,
  createTypedError
}) {
  const scopeKey = normalizeBaseURLKey(favoriteToggle && favoriteToggle.scopeKey);
  const model = (favoriteToggle && typeof favoriteToggle.model === 'string') ? favoriteToggle.model.trim() : '';
  const wantFavorite = favoriteToggle ? favoriteToggle.favorite : undefined;
  const hasReasoningPatch = Boolean(
    favoriteToggle && Object.prototype.hasOwnProperty.call(favoriteToggle, 'reasoningEffort')
  );
  const reasoningEffort = hasReasoningPatch && typeof favoriteToggle.reasoningEffort === 'string'
    ? normalizeReasoningEffort(favoriteToggle.reasoningEffort)
    : null;
  const toggleSchemaErrors = [];
  if (!scopeKey) toggleSchemaErrors.push('favoriteToggle.scopeKey must be a valid Base URL');
  if (!model) toggleSchemaErrors.push('favoriteToggle.model must be a non-empty string');
  if (typeof wantFavorite !== 'boolean') toggleSchemaErrors.push('favoriteToggle.favorite must be a boolean');
  if (hasReasoningPatch && !(typeof favoriteToggle.reasoningEffort === 'string' && (favoriteToggle.reasoningEffort.trim() === '' || reasoningEffort))) {
    toggleSchemaErrors.push('favoriteToggle.reasoningEffort must be empty or a valid reasoning effort');
  }
  if (toggleSchemaErrors.length > 0) {
    return {
      error: createTypedError('INVALID_SCHEMA', 'favoriteToggle requires a valid Base URL scope, model, and favorite (true|false)', false, {
        schemaErrors: toggleSchemaErrors
      })
    };
  }

  const map = (mergedRaw.favoriteModelsByBaseURL && typeof mergedRaw.favoriteModelsByBaseURL === 'object' && !Array.isArray(mergedRaw.favoriteModelsByBaseURL))
    ? mergedRaw.favoriteModelsByBaseURL
    : {};
  const bucket = Array.isArray(map[scopeKey]) ? map[scopeKey] : [];
  let favorites;
  if (wantFavorite) {
    if (bucket.includes(model)) {
      favorites = [...bucket];
    } else {
      if (bucket.length >= 50) {
        return {
          error: createTypedError('CAP_EXCEEDED', 'Danh sách yêu thích đã đạt tối đa 50 model cho provider này', false, {
            capType: 'items',
            limit: 50,
            actual: bucket.length + 1,
            model
          })
        };
      }
      favorites = [...bucket, model];
    }
  } else {
    favorites = bucket.filter((item) => item !== model);
  }
  mergedRaw.favoriteModelsByBaseURL = { ...map, [scopeKey]: favorites };
  if (normalizeBaseURLKey(mergedRaw.baseURL) === scopeKey) mergedRaw.favoriteModels = favorites;

  const rawReasoningMap = (mergedRaw.favoriteReasoningByBaseURL && typeof mergedRaw.favoriteReasoningByBaseURL === 'object' && !Array.isArray(mergedRaw.favoriteReasoningByBaseURL))
    ? mergedRaw.favoriteReasoningByBaseURL
    : {};
  const scopeReasoning = (rawReasoningMap[scopeKey] && typeof rawReasoningMap[scopeKey] === 'object' && !Array.isArray(rawReasoningMap[scopeKey]))
    ? { ...rawReasoningMap[scopeKey] }
    : {};
  if (wantFavorite) {
    if (hasReasoningPatch) {
      if (reasoningEffort) scopeReasoning[model] = reasoningEffort;
      else delete scopeReasoning[model];
    }
  } else {
    delete scopeReasoning[model];
  }
  const nextReasoningMap = { ...rawReasoningMap };
  if (Object.keys(scopeReasoning).length > 0) nextReasoningMap[scopeKey] = scopeReasoning;
  else delete nextReasoningMap[scopeKey];
  mergedRaw.favoriteReasoningByBaseURL = nextReasoningMap;

  return { result: { scopeKey, favorites, reasoningEfforts: { ...scopeReasoning } } };
}
