import {X} from 'lucide-react';
import {useState} from 'react';
import {
  HEALTH_PROFILES,
  HYDERABAD_LOCALITIES,
  type HealthProfileId,
} from '../styles/tokens';

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
  locality: string;
  profile: HealthProfileId;
  onSave: (locality: string, profile: HealthProfileId) => void;
}

export function OnboardingModal({
  open,
  onClose,
  locality,
  profile,
  onSave,
}: OnboardingModalProps) {
  const [selectedLoc, setSelectedLoc] = useState(locality);
  const [selectedProfile, setSelectedProfile] = useState<HealthProfileId>(profile);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="w-full max-w-lg rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="onboarding-title"
              className="font-display text-xl font-medium tracking-tight text-stone-950 dark:text-stone-100"
            >
              AirSense Preferences
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Set your default Hyderabad neighborhood and health sensitivity profile.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferences"
            className="p-1.5 rounded-sm text-stone-500 hover:bg-stone-100 dark:hover:bg-neutral-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
            Default Hyderabad Locality
          </label>
          <div className="grid grid-cols-2 gap-2">
            {HYDERABAD_LOCALITIES.map((loc) => (
              <button
                key={loc.slug}
                type="button"
                onClick={() => setSelectedLoc(loc.name)}
                className={`px-3 py-2 rounded-sm border text-left text-xs font-medium transition-colors ${
                  selectedLoc === loc.name
                    ? 'border-[#1E3A8A] dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-[#1E3A8A] dark:text-blue-200'
                    : 'border-stone-200 dark:border-neutral-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-neutral-800'
                }`}
              >
                {loc.name}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
            Health Profile
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {HEALTH_PROFILES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedProfile(p.id)}
                className={`p-3 rounded-sm border text-left transition-colors ${
                  selectedProfile === p.id
                    ? 'border-[#1E3A8A] dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-[#1E3A8A] dark:text-blue-200'
                    : 'border-stone-200 dark:border-neutral-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-neutral-800'
                }`}
              >
                <div className="text-xs font-semibold">{p.label}</div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                  {p.note}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(selectedLoc, selectedProfile);
              onClose();
            }}
            className="px-4 py-2 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
          >
            Save Preferences
          </button>
        </div>
      </div>
    </div>
  );
}
