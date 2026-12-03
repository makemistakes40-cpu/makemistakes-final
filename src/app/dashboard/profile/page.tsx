"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Map as MapIcon,
  Globe,
  ShieldCheck,
  Settings as SettingsIcon,
  CreditCard,
  Terminal,
  User,
  Camera,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { getOnboardingProfile, UserOnboardingProfile } from "@/lib/onboardingStore";
import { getJourneyUserId } from "@/lib/journeyUser";

interface ProfileState {
  fullName: string;
  username: string;
  bio: string;
  email: string;
  location: string;
  website: string;
  github: string;
  twitter: string;
  linkedin: string;
  avatarUrl: string;
  phone: string;
}

const INITIAL_PROFILE: ProfileState = {
  fullName: "",
  username: "",
  bio: "",
  email: "",
  location: "",
  website: "",
  github: "",
  twitter: "",
  linkedin: "",
  avatarUrl: "",
  phone: "",
};

export default function ProfilePage() {
  const router = useRouter();
  const userId = getJourneyUserId();

  const [profile] = useState<UserOnboardingProfile | null>(() => getOnboardingProfile());
  const [loading, setLoading] = useState(true);
  const [profileState, setProfileState] = useState<ProfileState>(INITIAL_PROFILE);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [customAvatarInput, setCustomAvatarInput] = useState("");

  const loadData = useCallback(async () => {
    try {
      const authHeaders: Record<string, string> = {};
      if (typeof window !== "undefined") {
        const token = localStorage.getItem("auth_token") || localStorage.getItem("token");
        if (token) authHeaders["Authorization"] = `Bearer ${token}`;
      }

      const profRes = await fetch("/api/settings/profile", {
        headers: authHeaders,
        credentials: "same-origin",
      });
      if (profRes.ok) {
        const pData = await profRes.json();
        if (pData.profile) {
          setProfileState((prev) => ({
            ...prev,
            ...pData.profile,
            email: pData.profile.email || (userId.includes("@") ? userId : prev.email),
          }));
        }
      }
    } catch (err) {
      console.warn("Failed to load profile:", err);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    const startLoading = async () => {
      await loadData();
    };
    void startLoading();
  }, [loadData]);

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    try {
      setSaveStatus("saving");
      setErrorMessage("");

      const authHeaders: Record<string, string> = {};
      if (typeof window !== "undefined") {
        const token = localStorage.getItem("auth_token") || localStorage.getItem("token");
        if (token) authHeaders["Authorization"] = `Bearer ${token}`;
      }

      const res = await fetch("/api/settings/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        credentials: "same-origin",
        body: JSON.stringify({ userId, profile: profileState }),
      });

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.profile) setProfileState((prev) => ({ ...prev, ...data.profile }));
        setSaveStatus("saved");
        setTimeout(() => setSaveStatus("idle"), 3000);
      } else {
        const errData = await res.json().catch(() => ({}));
        setErrorMessage(errData.error || "Save failed.");
        setSaveStatus("error");
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error && err.message ? err.message : "Network error. Failed to save changes.");
      setSaveStatus("error");
    }
  };

  const navItems = [
    { id: "buildos", label: "BuildOS", icon: LayoutDashboard, href: "/dashboard" },
    { id: "journey", label: "Product Journey", icon: MapIcon, href: "/dashboard/journey" },
    { id: "products", label: "Products", icon: Globe, href: "/dashboard/products" },
    { id: "portfolio", label: "Portfolio", icon: ShieldCheck, href: "/dashboard/portfolio" },
    { id: "billing", label: "Billing", icon: CreditCard, href: "/dashboard/billing" },
    { id: "settings", label: "Settings", icon: SettingsIcon, href: "/dashboard/settings" },
  ];

  const userInitial = (profileState.fullName || profile?.whoAreYouRole || "U")
    .charAt(0)
    .toUpperCase();

  return (
    <div className="h-screen bg-[#F5F5F0] text-zinc-900 font-sans antialiased selection:bg-teal-700 selection:text-white flex flex-col lg:flex-row overflow-hidden">
      {/* ================================================================ */}
      {/* SIDEBAR                                                          */}
      {/* ================================================================ */}
      <aside className="w-full lg:w-[210px] h-auto lg:h-screen bg-white border-b lg:border-b-0 lg:border-r border-zinc-200 flex flex-col justify-between shrink-0 py-6 px-4 overflow-y-auto lg:sticky lg:top-0 z-30">
        <div className="flex flex-col gap-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-zinc-900 font-bold no-underline group px-1"
          >
            <div className="h-8 w-8 rounded-xl bg-teal-700 flex items-center justify-center text-white font-black text-xs font-mono shadow-sm shadow-teal-700/20 group-hover:scale-105 transition-transform shrink-0">
              <Terminal className="h-4 w-4 text-white" />
            </div>
            <div className="leading-tight">
              <span className="font-bold text-base block text-zinc-900 tracking-tight">BuildOS</span>
              <span className="text-[10px] font-mono text-teal-700 block font-semibold -mt-0.5">
                MakeMistakes OS v6.0
              </span>
            </div>
          </Link>

          <nav className="flex flex-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.href !== "#") router.push(item.href);
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-[13px] font-sans transition-all cursor-pointer border text-zinc-500 hover:text-zinc-800 hover:bg-zinc-50 border-transparent font-normal"
                >
                  <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Profile sidebar item (bottom-left) */}
        <div className="px-1 pt-4">
          <Link
            href="/dashboard/profile"
            title="Profile"
            aria-label="Profile"
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-[13px] font-sans transition-all cursor-pointer border bg-teal-50 border-teal-100 text-teal-900 font-semibold"
          >
            <User className="h-4 w-4 shrink-0 text-teal-700" />
            <span className="truncate">Profile</span>
          </Link>
        </div>
      </aside>

      {/* ================================================================ */}
      {/* MAIN CONTENT                                                     */}
      {/* ================================================================ */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-y-auto">
        <header className="h-14 border-b border-zinc-200 bg-white px-7 flex items-center justify-between shrink-0 sticky top-0 z-20">
          <div>
            <h1 className="text-sm font-bold text-zinc-900 tracking-tight font-sans">Profile</h1>
            <p className="text-[11px] text-zinc-400 font-sans -mt-0.5">
              Manage your public profile and personal details.
            </p>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6 sm:p-8 max-w-6xl mx-auto w-full space-y-8">
          {loading ? (
            <div className="py-20 text-center bg-white border border-zinc-200 rounded-3xl space-y-2">
              <RefreshCw className="h-6 w-6 animate-spin text-teal-700 mx-auto" />
              <p className="text-xs font-mono text-zinc-400">Loading profile...</p>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} className="bg-white border border-zinc-200 rounded-3xl p-7 sm:p-9 space-y-7 shadow-xs">
              <div className="border-b border-zinc-100 pb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-serif font-bold text-zinc-900">Profile Information</h2>
                  <p className="text-xs text-zinc-500 font-sans mt-0.5">
                    Update your public profile details and social connections.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={saveStatus === "saving"}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-teal-800 hover:bg-teal-700 text-white text-xs font-semibold font-sans transition-all cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  {saveStatus === "saving" ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : saveStatus === "saved" ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                      <span>✓ Changes saved</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>

              {saveStatus === "error" && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-sans flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-rose-600" />
                    <span>{errorMessage || "Save failed. Please try again."}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveProfile}
                    className="text-xs font-mono font-bold underline cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Profile Photo Avatar */}
              <div className="flex items-center gap-5">
                <div className="relative group">
                  {profileState.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={profileState.avatarUrl}
                      alt="Avatar"
                      className="h-16 w-16 rounded-full object-cover border-2 border-teal-700"
                    />
                  ) : (
                    <div className="h-16 w-16 rounded-full bg-zinc-800 text-white text-xl font-mono font-bold flex items-center justify-center border-2 border-zinc-700">
                      {userInitial}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAvatarModal(true)}
                    className="absolute bottom-0 right-0 h-6 w-6 rounded-full bg-teal-700 text-white flex items-center justify-center shadow-md cursor-pointer hover:bg-teal-600 transition-colors"
                  >
                    <Camera className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-zinc-900 font-sans">
                    {profileState.fullName || "Your Profile Photo"}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAvatarModal(true)}
                    className="mt-1 text-xs font-mono text-teal-700 hover:text-teal-900 font-semibold cursor-pointer"
                  >
                    Change Photo →
                  </button>
                </div>
              </div>

              {/* Form Inputs Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">Full Name</label>
                  <input
                    type="text"
                    value={profileState.fullName}
                    onChange={(e) => setProfileState({ ...profileState, fullName: e.target.value })}
                    placeholder="e.g. Arjun Mehta"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">Username</label>
                  <input
                    type="text"
                    value={profileState.username}
                    onChange={(e) => setProfileState({ ...profileState, username: e.target.value })}
                    placeholder="e.g. arjunmehta"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">Bio</label>
                  <textarea
                    rows={3}
                    value={profileState.bio}
                    onChange={(e) => setProfileState({ ...profileState, bio: e.target.value })}
                    placeholder="Tell builders and recruiters about your engineering journey..."
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">Email Address</label>
                  <input
                    type="email"
                    value={profileState.email}
                    onChange={(e) => setProfileState({ ...profileState, email: e.target.value })}
                    placeholder="name@example.com"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">
                    Mobile Number (WhatsApp / SMS)
                  </label>
                  <input
                    type="tel"
                    value={profileState.phone}
                    onChange={(e) => setProfileState({ ...profileState, phone: e.target.value })}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">Location</label>
                  <input
                    type="text"
                    value={profileState.location}
                    onChange={(e) => setProfileState({ ...profileState, location: e.target.value })}
                    placeholder="e.g. Bengaluru, India"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">Website / Portfolio Link</label>
                  <input
                    type="url"
                    value={profileState.website}
                    onChange={(e) => setProfileState({ ...profileState, website: e.target.value })}
                    placeholder="https://yourwebsite.com"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">GitHub Profile</label>
                  <input
                    type="text"
                    value={profileState.github}
                    onChange={(e) => setProfileState({ ...profileState, github: e.target.value })}
                    placeholder="https://github.com/username"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">Twitter / X Handle</label>
                  <input
                    type="text"
                    value={profileState.twitter}
                    onChange={(e) => setProfileState({ ...profileState, twitter: e.target.value })}
                    placeholder="@username"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-zinc-700 block">LinkedIn Profile</label>
                  <input
                    type="text"
                    value={profileState.linkedin}
                    onChange={(e) => setProfileState({ ...profileState, linkedin: e.target.value })}
                    placeholder="https://linkedin.com/in/username"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
                  />
                </div>
              </div>
            </form>
          )}
        </main>
      </div>

      {/* ============================================================ */}
      {/* AVATAR PHOTO MODAL                                           */}
      {/* ============================================================ */}
      {showAvatarModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-7 max-w-md w-full space-y-4 shadow-2xl">
            <h3 className="text-base font-serif font-bold text-zinc-900">Change Profile Photo</h3>
            <p className="text-xs text-zinc-500 font-sans">
              Enter an image URL for your profile avatar.
            </p>

            <input
              type="url"
              value={customAvatarInput}
              onChange={(e) => setCustomAvatarInput(e.target.value)}
              placeholder="https://example.com/avatar.jpg"
              className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-sans text-zinc-900 focus:outline-none focus:border-teal-700"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAvatarModal(false)}
                className="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (customAvatarInput.trim()) {
                    setProfileState({ ...profileState, avatarUrl: customAvatarInput.trim() });
                  }
                  setShowAvatarModal(false);
                }}
                className="px-4 py-2 rounded-xl bg-teal-800 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                Apply Photo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
