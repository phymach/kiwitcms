/** Contents of a file in the format used by the .add_attachment() RPC methods */
export function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split('base64,')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Same as "2026-12-31T23:59:59.123" but easier to read */
export function formatDate(value: string | null): string {
  return (value ?? '').replace('T', ' ').slice(0, 19)
}
