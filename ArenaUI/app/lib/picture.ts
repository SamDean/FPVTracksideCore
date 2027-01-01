// A pilot's picture, made ready to send.

/** As large as FPVTrackside keeps. A phone's own pictures are ten times the bytes. */
const MOST = 1024
const QUALITY = 0.9

/** The same shape, with no side longer than `most`. Never larger than it was. */
export function fitWithin(width: number, height: number, most: number): { width: number, height: number } {
  const scale = Math.min(1, most / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** The picture the right way up as a small JPEG, in base64. FPVTrackside doesn't read a phone's rotation tag. */
export async function pictureToSend(file: Blob): Promise<string> {
  let picture: ImageBitmap
  try {
    picture = await createImageBitmap(file, { imageOrientation: 'from-image' })
  }
  catch (error) {
    throw new Error('That picture can\'t be read. Try another one, such as a JPEG.', { cause: error })
  }
  const canvas = document.createElement('canvas')
  Object.assign(canvas, fitWithin(picture.width, picture.height, MOST))
  const c = canvas.getContext('2d')!
  // A JPEG has no see-through parts, and they would turn black.
  c.fillStyle = '#ffffff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.imageSmoothingQuality = 'high'
  c.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return canvas.toDataURL('image/jpeg', QUALITY).split(',')[1]!
}
