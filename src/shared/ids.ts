import { customAlphabet } from 'nanoid'

const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
const gen = customAlphabet(alphabet, 12)

/** Opaque 12-char id, safe as a Windows file name. */
export function newId(): string {
  return gen()
}
