import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

/**
 * Hands a place file to the user. On Android the file is written to the app's
 * cache and offered through the share sheet (Drive, Files, email, …) so it can
 * reach a computer with Roblox Studio; in a browser it downloads directly.
 */
export async function savePlaceFile(fileName: string, contents: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const file = await Filesystem.writeFile({
      path: fileName,
      data: contents,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    })
    await Share.share({
      title: fileName,
      text: 'Your Rostudio place — open it in Roblox Studio.',
      url: file.uri,
      dialogTitle: 'Save your place file',
    })
    return
  }

  const url = URL.createObjectURL(new Blob([contents], { type: 'application/xml' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
