import React, { useEffect, useId, useRef, useState } from "react";
import {
  ArticleCreationProfile,
  ArticleCreationProfileInput,
  fetchArticleCreationProfiles,
  saveArticleCreationProfile,
} from "./articleCreationProfiles.ts";

interface ArticleProfileControlsProps {
  value: ArticleCreationProfileInput;
  onApply: (profile: ArticleCreationProfile) => void;
  onDefaultLoaded?: (profile: ArticleCreationProfile) => void;
  applyDefaultOnLoad?: boolean;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
}

export const ArticleProfileControls: React.FC<ArticleProfileControlsProps> = ({
  value,
  onApply,
  onDefaultLoaded,
  applyDefaultOnLoad = false,
  onNotification,
}) => {
  const [profiles, setProfiles] = useState<ArticleCreationProfile[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [profileName, setProfileName] = useState("");
  const [makeDefault, setMakeDefault] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const controlId = useId();
  const onApplyRef = useRef(onApply);
  const onDefaultLoadedRef = useRef(onDefaultLoaded);
  const applyDefaultOnLoadRef = useRef(applyDefaultOnLoad);
  onApplyRef.current = onApply;
  onDefaultLoadedRef.current = onDefaultLoaded;

  useEffect(() => {
    let active = true;
    fetchArticleCreationProfiles()
      .then(items => {
        if (!active) return;
        setProfiles(items);
        const defaultProfile = items.find(item => item.is_default);
        if (defaultProfile) {
          setSelectedId(defaultProfile.id);
          onDefaultLoadedRef.current?.(defaultProfile);
          if (applyDefaultOnLoadRef.current) onApplyRef.current(defaultProfile);
        }
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load article templates.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const applySelected = () => {
    const profile = profiles.find(item => item.id === selectedId);
    if (profile) onApply(profile);
  };

  const saveCurrent = async () => {
    if (!profileName.trim()) {
      setError("Enter a template name before saving.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const saved = await saveArticleCreationProfile(profileName.trim(), makeDefault, value);
      setProfiles(current => [
        ...current.filter(item => item.id !== saved.id && !(saved.is_default && item.is_default)),
        saved,
      ].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedId(saved.id);
      setProfileName("");
      setMakeDefault(false);
      onNotification?.("Template saved", `${saved.name} is ready to apply to new articles.`, "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save article template.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded border border-indigo-100 bg-indigo-50/60 p-2 dark:border-indigo-900 dark:bg-indigo-950/20">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300" htmlFor={`${controlId}-profile`}>
          Article template
        </label>
        <select
          id={`${controlId}-profile`}
          value={selectedId}
          disabled={loading || profiles.length === 0}
          onChange={event => setSelectedId(event.target.value)}
          className="min-w-40 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="">{loading ? "Loading…" : profiles.length ? "Choose template" : "No saved templates"}</option>
          {profiles.map(profile => (
            <option key={profile.id} value={profile.id}>
              {profile.name}{profile.is_default ? " (Default)" : ""}
            </option>
          ))}
        </select>
        <button type="button" disabled={!selectedId} onClick={applySelected} className="rounded bg-indigo-600 px-2 py-1 text-xs font-semibold text-white disabled:opacity-40">
          Apply
        </button>
        <input
          aria-label="New article template name"
          value={profileName}
          onChange={event => setProfileName(event.target.value)}
          placeholder="Save current fields as…"
          className="min-w-40 flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
        />
        <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
          <input type="checkbox" checked={makeDefault} onChange={event => setMakeDefault(event.target.checked)} />
          Default
        </label>
        <button type="button" disabled={saving || !profileName.trim()} onClick={saveCurrent} className="rounded border border-indigo-300 px-2 py-1 text-xs font-semibold text-indigo-700 disabled:opacity-40 dark:border-indigo-700 dark:text-indigo-300">
          {saving ? "Saving…" : "Save template"}
        </button>
      </div>
      {error && <p role="alert" className="mt-1 text-[11px] text-red-700">{error}</p>}
    </div>
  );
};
