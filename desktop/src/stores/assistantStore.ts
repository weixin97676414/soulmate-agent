import { create } from 'zustand'

import {
  BUILTIN_AVATARS,
  CUSTOM_AVATARS,
  avatarTokenForUrl,
  normalizeStoredAvatar,
  pickAvatar,
  resolveAvatar,
} from '@/services/avatarPack'
import { useAppStore } from '@/stores/appStore'
import type { AssistantProfile } from '@/types'

interface AssistantState {
  assistants: AssistantProfile[]
  defaultAssistantId: string
  





  legacyIds: Record<string, string>
  
  activeId: string | null
  










  picked: boolean
  loading: boolean

  










  editRequestId: string
  openEditor: (id: string) => void
  clearEditRequest: () => void

  










  newRequest: boolean
  openNewBuddy: () => void
  clearNewRequest: () => void

  load: () => Promise<void>
  setActive: (id: string | null) => void
  
  onActiveChanged: ((profile: AssistantProfile | null) => void) | null
  setOnActiveChanged: (cb: ((profile: AssistantProfile | null) => void) | null) => void
  preview: (id: string, changes: Partial<AssistantProfile>) => void
  save: (profile: AssistantProfile) => Promise<void>
  remove: (id: string) => Promise<void>
}

function pickInitialAssistant(
  assistants: AssistantProfile[],
  defaultId: string,
): string | null {
  if (assistants.some((item) => item.id === defaultId)) return defaultId
  return assistants[0]?.id ?? null
}























async function assignMissingAvatars(assistants: AssistantProfile[]): Promise<void> {
  const api = useAppStore.getState().api
  if (!api || CUSTOM_AVATARS.length === 0) return

  const writeAvatar = async (profile: AssistantProfile, avatar: string): Promise<void> => {
    try {
      await api.updateAssistant(profile.id, { ...profile, avatar })
      
      useAssistantStore.setState((state) => ({
        assistants: state.assistants.map((item) =>
          item.id === profile.id ? { ...item, avatar } : item,
        ),
      }))
    } catch {
      
    }
  }

  
  
  
  const normalized: AssistantProfile[] = []
  for (const item of assistants) {
    if (!item.avatar) {
      normalized.push(item)
      continue
    }
    const stored = normalizeStoredAvatar(item.avatar, 'custom')
    if (stored !== item.avatar) await writeAvatar(item, stored)
    normalized.push(stored === item.avatar ? item : { ...item, avatar: stored })
  }

  
  const used = new Set(normalized.map((item) => resolveAvatar(item)).filter(Boolean))
  const pending = normalized.filter((item) => !item.avatar && !BUILTIN_AVATARS[item.id])
  if (pending.length === 0) return

  for (const profile of pending) {
    const pickedUrl = pickAvatar(used, profile.id)
    if (!pickedUrl) return
    used.add(pickedUrl)
    
    const avatar = avatarTokenForUrl(pickedUrl, 'custom') || pickedUrl
    await writeAvatar(profile, avatar)
  }
}

export const useAssistantStore = create<AssistantState>((set, get) => ({
  assistants: [],
  defaultAssistantId: '',
  
  legacyIds: {},
  activeId: null,
  picked: false,
  loading: false,
  editRequestId: '',
  onActiveChanged: null,
  setOnActiveChanged: (cb) => set({ onActiveChanged: cb }),
  newRequest: false,

  openEditor: (id) => set({ editRequestId: id }),
  clearEditRequest: () => set({ editRequestId: '' }),
  openNewBuddy: () => set({ newRequest: true }),
  clearNewRequest: () => set({ newRequest: false }),

  load: async () => {
    const api = useAppStore.getState().api
    if (!api) return
    set({ loading: true })
    try {
      const payload = await api.getAssistants()
      set((state) => ({
        assistants: payload.assistants,
        defaultAssistantId: payload.default_assistant,
        legacyIds: payload.legacy_ids ?? {},
        
        activeId:
          state.activeId && payload.assistants.some((item) => item.id === state.activeId)
            ? state.activeId
            : pickInitialAssistant(payload.assistants, payload.default_assistant),
      }))
      
      
      
      void assignMissingAvatars(payload.assistants)
    } finally {
      set({ loading: false })
    }
  },

  
  
  setActive: (id) => {
    set({ activeId: id, picked: true })
    
    
    
    
    
    
    
    
    const profile = id ? get().assistants.find((item) => item.id === id) : null
    useAssistantStore.getState().onActiveChanged?.(profile ?? null)
  },

  











  preview: (id, changes) =>
    set((state) => ({
      assistants: state.assistants.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    })),

  save: async (profile) => {
    const api = useAppStore.getState().api
    if (!api) return
    const exists = get().assistants.some((item) => item.id === profile.id)
    if (exists) {
      await api.updateAssistant(profile.id, profile)
    } else {
      await api.createAssistant(profile)
    }
    await get().load()
    
    
    if (get().activeId === profile.id) {
      get().onActiveChanged?.(profile)
    }
  },

  remove: async (id) => {
    const api = useAppStore.getState().api
    if (!api) return
    await api.deleteAssistant(id)
    if (get().activeId === id) set({ activeId: null })
    await get().load()
  },

}))


export function useActiveAssistant(): AssistantProfile | null {
  return useAssistantStore((state) => {
    if (!state.activeId) return null
    return state.assistants.find((item) => item.id === state.activeId) ?? null
  })
}
