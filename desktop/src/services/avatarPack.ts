





































const builtinModules = import.meta.glob<string>('../assets/avatar-pack/builtin/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
})

export const BUILTIN_AVATARS: Record<string, string> = {}
for (const [path, url] of Object.entries(builtinModules)) {
  
  const id = path.split('/').pop()?.replace(/\.jpg$/i, '') ?? ''
  if (id) BUILTIN_AVATARS[id] = url
}

const customModules = import.meta.glob<string>('../assets/avatar-pack/custom/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
})









export const CUSTOM_AVATARS: string[] = Object.entries(customModules)
  .sort(([a], [b]) => {
    const num = (p: string) => Number(p.split('/').pop()?.replace(/\.jpg$/i, '')) || 0
    return num(a) - num(b)
  })
  .map(([, url]) => url)

const groupModules = import.meta.glob<string>('../assets/avatar-pack/groups/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
})










export const GROUP_AVATARS: string[] = Object.entries(groupModules)
  .sort(([a], [b]) => {
    const num = (p: string) => Number(p.split('/').pop()?.replace(/\.jpg$/i, '')) || 0
    return num(a) - num(b)
  })
  .map(([, url]) => url)





const CUSTOM_TOKEN_PREFIX = 'pool:custom:'
const GROUP_TOKEN_PREFIX = 'pool:group:'

export type AvatarPool = 'custom' | 'group'

function entriesByNumber(modules: Record<string, string>): Map<number, string> {
  const map = new Map<number, string>()
  for (const [path, url] of Object.entries(modules)) {
    const filename = path.split('/').pop() ?? ''
    const num = Number(filename.replace(/\.jpg$/i, ''))
    if (Number.isInteger(num) && num > 0) map.set(num, url)
  }
  return map
}

const CUSTOM_BY_NUM = entriesByNumber(customModules)
const GROUP_BY_NUM = entriesByNumber(groupModules)

function reverseNumbers(map: Map<number, string>): Map<string, number> {
  const reverse = new Map<string, number>()
  for (const [num, url] of map) reverse.set(url, num)
  return reverse
}

const CUSTOM_NUM_BY_URL = reverseNumbers(CUSTOM_BY_NUM)
const GROUP_NUM_BY_URL = reverseNumbers(GROUP_BY_NUM)

function byNumOf(pool: AvatarPool): Map<number, string> {
  return pool === 'group' ? GROUP_BY_NUM : CUSTOM_BY_NUM
}

function numByUrlOf(pool: AvatarPool): Map<string, number> {
  return pool === 'group' ? GROUP_NUM_BY_URL : CUSTOM_NUM_BY_URL
}

function tokenPrefixOf(pool: AvatarPool): string {
  return pool === 'group' ? GROUP_TOKEN_PREFIX : CUSTOM_TOKEN_PREFIX
}


function poolNumberFromLegacyPath(text: string): number | null {
  const isLocal =
    text.startsWith('file:') ||
    text.startsWith('/') ||
    text.startsWith('./') ||
    text.startsWith('../') ||
    text.startsWith('assets/') ||
    /^[A-Za-z]:[\\/]/.test(text)
  if (!isLocal) return null
  const filename = decodeURIComponent(text.split(/[\\/]/).pop() ?? '')
    .split('?')[0]
    .split('#')[0]
  const match = /^(\d+)(?:-[A-Za-z0-9_-]+)?\.(?:jpe?g|png|webp)$/i.exec(filename)
  if (!match) return null
  const num = Number(match[1])
  return Number.isInteger(num) && num > 0 ? num : null
}







export function normalizeStoredAvatar(raw: string | undefined, pool: AvatarPool = 'custom'): string {
  const text = (raw ?? '').trim()
  if (!text) return ''
  const prefix = tokenPrefixOf(pool)
  const byNum = byNumOf(pool)
  if (text.startsWith(prefix)) {
    const num = Number(text.slice(prefix.length))
    return Number.isInteger(num) && byNum.has(num) ? `${prefix}${num}` : ''
  }
  if (text.startsWith('data:') || text.startsWith('http://') || text.startsWith('https://')) {
    return text
  }
  const num = poolNumberFromLegacyPath(text)
  return num !== null && byNum.has(num) ? `${prefix}${num}` : ''
}


export function storedAvatarUrl(stored: string, pool: AvatarPool = 'custom'): string {
  if (!stored) return ''
  const prefix = tokenPrefixOf(pool)
  if (stored.startsWith(prefix)) {
    const num = Number(stored.slice(prefix.length))
    return Number.isInteger(num) ? byNumOf(pool).get(num) ?? '' : ''
  }
  return stored
}


export function avatarTokenForUrl(url: string, pool: AvatarPool = 'custom'): string {
  const num = numByUrlOf(pool).get(url)
  return num ? `${tokenPrefixOf(pool)}${num}` : ''
}


















export function resolveAvatar(profile: { id?: string; avatar?: string }): string {
  const stored = normalizeStoredAvatar(profile.avatar, 'custom')
  const own = storedAvatarUrl(stored, 'custom')
  if (own) return own
  const builtin = profile.id ? BUILTIN_AVATARS[profile.id] : ''
  if (builtin) return builtin
  
  return profile.id ? pickFromPool(CUSTOM_AVATARS, [], profile.id) : ''
}










function pickFromPool(pool: readonly string[], used: Iterable<string>, seed: string): string {
  if (pool.length === 0) return ''
  const taken = new Set(used)
  const free = pool.filter((url) => !taken.has(url))
  const candidates = free.length > 0 ? free : pool
  
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return candidates[hash % candidates.length] ?? ''
}






export function pickAvatar(used: Iterable<string>, seed: string): string {
  return pickFromPool(CUSTOM_AVATARS, used, seed)
}








export function pickGroupAvatar(used: Iterable<string>, seed: string): string {
  return pickFromPool(GROUP_AVATARS, used, seed)
}








export function resolveGroupAvatar(group: { avatar?: string }): string {
  const stored = normalizeStoredAvatar(group.avatar, 'group')
  return storedAvatarUrl(stored, 'group')
}
