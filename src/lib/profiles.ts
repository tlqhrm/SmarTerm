export interface Profile {
  id: string;
  name: string;
  shell?: string;
  cwd?: string;
  env?: Record<string, string>;
  isDefault?: boolean;
  createdAt: number;
}

const STORAGE_KEY = "smarterm-profiles";

export function loadProfiles(): Profile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveProfiles(profiles: Profile[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
  } catch { /* quota */ }
}

export function generateProfileId(): string {
  return `prof-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function addProfile(profiles: Profile[], profile: Omit<Profile, "id" | "createdAt">): Profile[] {
  const updated = [
    ...profiles,
    { ...profile, id: generateProfileId(), createdAt: Date.now() },
  ];
  saveProfiles(updated);
  return updated;
}

export function updateProfile(profiles: Profile[], id: string, updates: Partial<Omit<Profile, "id" | "createdAt">>): Profile[] {
  const updated = profiles.map((p) =>
    p.id === id ? { ...p, ...updates } : p,
  );
  saveProfiles(updated);
  return updated;
}

export function deleteProfile(profiles: Profile[], id: string): Profile[] {
  const updated = profiles.filter((p) => p.id !== id);
  saveProfiles(updated);
  return updated;
}

export function getDefaultProfile(profiles: Profile[]): Profile | undefined {
  return profiles.find((p) => p.isDefault) ?? profiles[0];
}
