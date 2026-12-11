export function inviteUrl(code: string) {
  return new URL(`/join/${code}`, import.meta.env.VITE_PUBLIC_URL || location.origin).href
}

// 手机上直接调起系统分享（可发到微信）；不支持就复制链接，复制也不行就选中链接让人手动复制
export async function shareInvite(code: string): Promise<string> {
  const url = inviteUrl(code)
  if (navigator.share) {
    try {
      await navigator.share({ title: '技能麻将', text: `来技能麻将，房号 ${code}`, url })
      return ''
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return ''
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return '已复制邀请链接'
  } catch {
    const field = document.getElementById('invite-url')
    if (field instanceof HTMLInputElement) field.select()
    return '请手动复制链接'
  }
}
