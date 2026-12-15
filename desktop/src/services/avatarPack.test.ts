import { describe, expect, it } from 'vitest'

import {
  BUILTIN_AVATARS,
  CUSTOM_AVATARS,
  avatarTokenForUrl,
  normalizeStoredAvatar,
  pickAvatar,
  resolveAvatar,
  resolveGroupAvatar,
  storedAvatarUrl,
} from './avatarPack'

describe('avatarPack 稳定标识', () => {
  it('把开发模式写进配置的 /src 路径认回池子编号', () => {
    expect(normalizeStoredAvatar('/src/assets/avatar-pack/custom/19.jpg')).toBe('pool:custom:19')
  })

  it('把打包后带 hash 的 file:// 路径认回池子编号', () => {
    expect(
      normalizeStoredAvatar(
        "file:///C:/Users/l'y/AppData/Local/Programs/Soulmate%20Agent/resources/dist/assets/15-Biyb9axm.jpg",
      ),
    ).toBe('pool:custom:15')
  })

  it('保留用户上传的 data URL 与 https 外链', () => {
    const data = 'data:image/jpeg;base64,AAAA'
    expect(normalizeStoredAvatar(data)).toBe(data)
    expect(normalizeStoredAvatar('https://example.com/a.jpg')).toBe('https://example.com/a.jpg')
  })

  it('无法识别的本地路径与越界标识返回空串', () => {
    expect(normalizeStoredAvatar('file:///C:/tmp/nope.jpg')).toBe('')
    expect(normalizeStoredAvatar('pool:custom:999')).toBe('')
  })

  it('稳定标识能解析回当前环境 URL，旧路径与标识解析结果一致', () => {
    const token = 'pool:custom:19'
    const url = storedAvatarUrl(token)
    expect(url).toBeTruthy()
    expect(resolveAvatar({ id: 'any', avatar: token })).toBe(url)
    expect(resolveAvatar({ id: 'any', avatar: '/src/assets/avatar-pack/custom/19.jpg' })).toBe(url)
    expect(resolveAvatar({ avatar: 'file:///C:/x/assets/19-abc123.jpg' })).toBe(url)
  })

  it('旧 URL 失效时按内置 id / 池子兜底，不返回坏地址', () => {
    const builtinId = Object.keys(BUILTIN_AVATARS)[0] ?? ''
    expect(builtinId).toBeTruthy()
    expect(resolveAvatar({ id: builtinId, avatar: 'file:///C:/x/assets/unknown-abc.jpg' })).toBe(
      BUILTIN_AVATARS[builtinId],
    )
    expect(resolveAvatar({ id: 'custom-1', avatar: 'file:///C:/x/assets/unknown-abc.jpg' })).toBeTruthy()
  })

  it('池子 URL 能转成稳定标识', () => {
    const url = pickAvatar([], 'seed-1')
    expect(url).toBeTruthy()
    const token = avatarTokenForUrl(url)
    expect(token).toMatch(/^pool:custom:\d+$/)
    expect(CUSTOM_AVATARS).toContain(url)
  })

  it('群头像同样支持稳定标识', () => {
    expect(normalizeStoredAvatar('pool:group:6', 'group')).toBe('pool:group:6')
    expect(resolveGroupAvatar({ avatar: 'pool:group:6' })).toBeTruthy()
    expect(resolveGroupAvatar({ avatar: '/src/assets/avatar-pack/groups/6.jpg' })).toBe(
      resolveGroupAvatar({ avatar: 'pool:group:6' }),
    )
  })
})
