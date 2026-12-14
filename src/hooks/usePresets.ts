import { useCallback, useState } from 'react';
import { BUILTIN_PRESETS, findBuiltinPreset } from '../state/presetGallery';
import {
  deleteStoredPreset,
  getStoredPreset,
  listStoredPresets,
  saveStoredPreset,
  type StoredPreset,
} from '../state/presetLibrary';
import { PRESET_URL_PARAM, buildShareUrl } from '../state/presetUrl';
import { deserializeSettings, settingsToJson } from '../state/serializeSettings';
import type { ChromashiftStore } from './useChromashiftStore';

export function usePresets(store: ChromashiftStore) {
  const { state, getState, actions } = store;
  const [savedPresets, setSavedPresets] = useState<StoredPreset[]>(() => listStoredPresets());
  const [presetStatus, setPresetStatus] = useState<string | null>(null);
  const [presetError, setPresetError] = useState<string | null>(state.ui.presetLoadError);

  const handleSavePreset = useCallback((name: string) => {
    const trimmed = name.trim();
    if (!trimmed) {
      setPresetError('Preset name cannot be empty.');
      return;
    }
    setSavedPresets(saveStoredPreset(trimmed, getState()));
    setPresetError(null);
    setPresetStatus(`Saved “${trimmed}”`);
  }, [getState]);

  const handleLoadPreset = useCallback((name: string) => {
    const preset = getStoredPreset(name);
    if (!preset) {
      setPresetError(`Preset “${name}” was not found.`);
      return;
    }
    actions.applySettings(preset.document.settings);
    setPresetError(null);
    setPresetStatus(`Loaded “${name}”`);
  }, [actions]);

  const handleDeletePreset = useCallback((name: string) => {
    setSavedPresets(deleteStoredPreset(name));
    setPresetStatus(`Deleted “${name}”`);
  }, []);

  const handleApplyBuiltinPreset = useCallback((id: string) => {
    const preset = findBuiltinPreset(id);
    if (!preset) return;
    actions.applySettings(preset.settings, preset.id);
    setPresetError(null);
    setPresetStatus(`Applied “${preset.name}”`);
  }, [actions]);

  const handleCompareWithBuiltin = useCallback((id: string) => {
    const preset = findBuiltinPreset(id);
    if (!preset) return;
    actions.setCompareSlotB(preset.name, preset.settings);
    actions.setCompareLayout('dual');
    setPresetError(null);
    setPresetStatus(`Comparing with “${preset.name}”`);
  }, [actions]);

  const handleCompareWithSaved = useCallback((name: string) => {
    const preset = getStoredPreset(name);
    if (!preset) {
      setPresetError(`Preset “${name}” was not found.`);
      return;
    }
    actions.setCompareSlotB(name, preset.document.settings);
    actions.setCompareLayout('dual');
    setPresetError(null);
    setPresetStatus(`Comparing with “${name}”`);
  }, [actions]);

  const handleCopyPresetUrl = useCallback(async () => {
    const snapshot = getState();
    const { url, timelineOmitted } = buildShareUrl(snapshot, window.location.href);
    // Keep the address bar in sync so a plain reload restores this look too.
    try {
      const current = new URL(window.location.href);
      current.searchParams.set(PRESET_URL_PARAM, new URL(url).searchParams.get(PRESET_URL_PARAM) ?? '');
      window.history.replaceState(null, '', current.toString());
    } catch {
      // history can be unavailable in embedded contexts; the copy still works
    }
    try {
      await navigator.clipboard.writeText(url);
      if (timelineOmitted) {
        // A warning, not a failure: the look is shared, the performance is not.
        setPresetError('Share URL copied without the timeline — it is too long for a URL. Export a preset file to share it.');
        setPresetStatus('Share URL copied (preset only)');
      } else {
        setPresetStatus('Share URL copied to clipboard');
        setPresetError(null);
      }
    } catch {
      setPresetError('Could not access the clipboard — the preset URL is in the address bar.');
    }
  }, [getState]);

  const handleExportPresetFile = useCallback(() => {
    const blob = new Blob([settingsToJson(getState())], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = 'chromashift-preset.json';
    link.click();
    URL.revokeObjectURL(href);
    setPresetStatus('Preset exported');
  }, [getState]);

  const handleImportPresetFile = useCallback(async (file: File) => {
    const text = await file.text();
    const doc = deserializeSettings(text);
    if (!doc) {
      setPresetError(`“${file.name}” is not a valid Chromashift preset (corrupted or incompatible version).`);
      return;
    }
    actions.applySettings(doc.settings);
    setPresetError(null);
    setPresetStatus(`Imported “${file.name}”`);
  }, [actions]);

  return {
    builtinPresets: BUILTIN_PRESETS,
    activePresetId: state.ui.activePresetId,
    savedPresets,
    presetStatus,
    presetError,
    handleSavePreset,
    handleLoadPreset,
    handleDeletePreset,
    handleApplyBuiltinPreset,
    handleCompareWithBuiltin,
    handleCompareWithSaved,
    handleCopyPresetUrl,
    handleExportPresetFile,
    handleImportPresetFile,
  };
}
